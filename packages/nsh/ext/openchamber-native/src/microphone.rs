use nsh_core::prelude::*;

#[derive(Clone, Debug, JsObject)]
pub struct MicrophoneStart {
    pub id: Option<u32>,
    pub refused: Option<String>,
}

impl MicrophoneStart {
    fn refused(reason: &str) -> Self {
        Self { id: None, refused: Some(reason.to_owned()) }
    }
}

#[module]
pub struct Microphone;

#[module]
impl Microphone {
    pub fn supported() -> bool {
        cfg!(target_os = "macos")
    }

    pub async fn open() -> MicrophoneStart {
        #[cfg(target_os = "macos")]
        return macos::open().await;
        #[cfg(not(target_os = "macos"))]
        MicrophoneStart::refused("unsupported")
    }

    pub async fn read(id: u32, frames: u32) -> Option<Vec<u8>> {
        #[cfg(target_os = "macos")]
        return macos::read(id, frames).await;
        #[cfg(not(target_os = "macos"))]
        {
            let _ = (id, frames);
            None
        }
    }

    pub fn close(id: u32) {
        #[cfg(target_os = "macos")]
        macos::close(id);
        #[cfg(not(target_os = "macos"))]
        let _ = id;
    }
}

#[cfg(any(target_os = "macos", test))]
mod recording {
    use std::{
        collections::VecDeque,
        sync::{
            Mutex,
            atomic::{AtomicBool, Ordering},
        },
    };

    pub(super) const RATE: usize = 16_000;
    const MOST_WAITING: usize = RATE * 30;

    #[derive(Default)]
    pub(super) struct Recording {
        samples: Mutex<VecDeque<f32>>,
        ended: AtomicBool,
        arrived: tokio::sync::Notify,
    }

    impl Recording {
        pub(super) fn push(&self, heard: &[f32]) {
            if let Ok(mut samples) = self.samples.lock() {
                samples.extend(heard);
                let over = samples.len().saturating_sub(MOST_WAITING);
                samples.drain(..over);
            }
            self.arrived.notify_waiters();
        }

        pub(super) fn end(&self) {
            self.ended.store(true, Ordering::Release);
            self.arrived.notify_waiters();
        }

        pub(super) fn ended(&self) -> bool {
            self.ended.load(Ordering::Acquire)
        }

        pub(super) async fn read(&self, frames: usize) -> Option<Vec<u8>> {
            let frames = frames.clamp(1, RATE);
            loop {
                let mut arrived = std::pin::pin!(self.arrived.notified());
                arrived.as_mut().enable();
                if self.ended() {
                    return None;
                }
                if let Some(bytes) = self.take(frames) {
                    return Some(bytes);
                }
                arrived.await;
            }
        }

        fn take(&self, frames: usize) -> Option<Vec<u8>> {
            let mut samples = self.samples.lock().ok()?;
            (samples.len() >= frames).then(|| samples.drain(..frames).flat_map(f32::to_le_bytes).collect())
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        fn floats(bytes: &[u8]) -> Vec<f32> {
            bytes.chunks_exact(4).map(|part| f32::from_le_bytes(part.try_into().unwrap())).collect()
        }

        #[test]
        fn hands_out_whole_frames_in_order_and_nothing_after_the_end() {
            let recording = Recording::default();
            recording.push(&[0.1, 0.2, 0.3]);
            assert_eq!(floats(&recording.take(2).unwrap()), [0.1, 0.2]);
            assert!(recording.take(2).is_none());
            recording.push(&[0.4]);
            assert_eq!(floats(&recording.take(2).unwrap()), [0.3, 0.4]);
            recording.end();
            assert!(recording.ended());
        }

        #[test]
        fn keeps_the_newest_half_minute_when_nobody_reads() {
            let recording = Recording::default();
            recording.push(&vec![0.0; MOST_WAITING]);
            recording.push(&[1.0]);
            let waiting = floats(&recording.take(MOST_WAITING).unwrap());
            assert_eq!(waiting.last(), Some(&1.0));
            assert!(recording.take(1).is_none());
        }
    }
}

#[cfg(target_os = "macos")]
pub(crate) use macos::{Feed, feed};

#[cfg(target_os = "macos")]
mod macos {
    use std::{
        collections::HashMap,
        ffi::c_void,
        sync::{
            Arc, Mutex, OnceLock,
            atomic::{AtomicU8, AtomicU32, Ordering},
        },
        time::Duration,
    };

    use nsh_platform_macos::{
        objc2::{Encoding, RefEncode, class, msg_send, rc::Retained, runtime::{AnyObject, Bool}},
        objc2_foundation::NSString,
    };

    use super::{
        MicrophoneStart,
        recording::{RATE, Recording},
    };

    const BUFFER_FRAMES: usize = 1365;
    const BUFFERS: usize = 4;

    struct Open {
        recording: Arc<Recording>,
        _source: Source,
    }

    enum Source {
        Queue { _queue: Queue },
        Feed,
    }

    fn recordings() -> &'static Mutex<HashMap<u32, Open>> {
        static RECORDINGS: OnceLock<Mutex<HashMap<u32, Open>>> = OnceLock::new();
        RECORDINGS.get_or_init(Mutex::default)
    }

    pub(super) async fn open() -> MicrophoneStart {
        static NEXT: AtomicU32 = AtomicU32::new(1);
        let recording = Arc::new(Recording::default());
        let source = match FEED.lock().ok().and_then(|feed| feed.clone()) {
            Some(Feed::Refuse) => return MicrophoneStart::refused("denied"),
            Some(Feed::Samples(samples)) => {
                play(samples, recording.clone());
                Source::Feed
            }
            None => {
                if !allowed().await {
                    return MicrophoneStart::refused("denied");
                }
                if !has_device() {
                    return MicrophoneStart::refused("missing");
                }
                let heard = recording.clone();
                match crate::sync::off_thread(move || Queue::start(heard)).await {
                    Ok(Ok(queue)) => Source::Queue { _queue: queue },
                    Ok(Err(status)) => {
                        eprintln!("[microphone] recording did not start ({status})");
                        return MicrophoneStart::refused("failed");
                    }
                    Err(_) => return MicrophoneStart::refused("failed"),
                }
            }
        };
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        match recordings().lock() {
            Ok(mut open) => open.insert(id, Open { recording, _source: source }),
            Err(_) => return MicrophoneStart::refused("failed"),
        };
        MicrophoneStart { id: Some(id), refused: None }
    }

    pub(super) async fn read(id: u32, frames: u32) -> Option<Vec<u8>> {
        let recording = recordings().lock().ok()?.get(&id)?.recording.clone();
        recording.read(frames as usize).await
    }

    pub(super) fn close(id: u32) {
        let Some(open) = recordings().lock().ok().and_then(|mut open| open.remove(&id)) else { return };
        open.recording.end();
        std::thread::spawn(move || drop(open));
    }

    #[derive(Clone)]
    pub(crate) enum Feed {
        Samples(Arc<Vec<f32>>),
        Refuse,
    }

    static FEED: Mutex<Option<Feed>> = Mutex::new(None);

    pub(crate) fn feed(next: Option<Feed>) {
        if let Ok(mut feed) = FEED.lock() {
            *feed = next;
        }
    }

    fn play(samples: Arc<Vec<f32>>, recording: Arc<Recording>) {
        std::thread::spawn(move || {
            let mut parts = samples.chunks(BUFFER_FRAMES);
            while !recording.ended() {
                recording.push(parts.next().unwrap_or(&[0.0; BUFFER_FRAMES]));
                std::thread::sleep(Duration::from_secs_f64(BUFFER_FRAMES as f64 / RATE as f64));
            }
        });
    }

    #[link(name = "AVFoundation", kind = "framework")]
    unsafe extern "C" {
        static AVMediaTypeAudio: &'static NSString;
    }

    unsafe extern "C" {
        static _NSConcreteGlobalBlock: c_void;
    }

    const AUTHORIZED: isize = 3;
    const UNDETERMINED: isize = 0;
    const BLOCK_IS_GLOBAL: i32 = 1 << 28;

    #[repr(C)]
    struct BlockDescriptor {
        reserved: usize,
        size: usize,
    }

    #[repr(C)]
    struct AnswerBlock {
        isa: *const c_void,
        flags: i32,
        reserved: i32,
        invoke: extern "C" fn(*const AnswerBlock, Bool),
        descriptor: &'static BlockDescriptor,
    }

    // SAFETY: the block captures nothing and is never written to.
    unsafe impl Sync for AnswerBlock {}

    // SAFETY: laid out as the block ABI's `Block_literal`.
    unsafe impl RefEncode for AnswerBlock {
        const ENCODING_REF: Encoding = Encoding::Block;
    }

    static DESCRIPTOR: BlockDescriptor = BlockDescriptor { reserved: 0, size: size_of::<AnswerBlock>() };
    static ANSWER: AnswerBlock = AnswerBlock {
        isa: &raw const _NSConcreteGlobalBlock,
        flags: BLOCK_IS_GLOBAL,
        reserved: 0,
        invoke: answered,
        descriptor: &DESCRIPTOR,
    };

    const NO_ANSWER: u8 = 0;
    const GRANTED: u8 = 1;
    const DENIED: u8 = 2;
    static ANSWERED: AtomicU8 = AtomicU8::new(NO_ANSWER);

    fn answer_arrived() -> &'static tokio::sync::Notify {
        static ARRIVED: OnceLock<tokio::sync::Notify> = OnceLock::new();
        ARRIVED.get_or_init(tokio::sync::Notify::new)
    }

    extern "C" fn answered(_block: *const AnswerBlock, granted: Bool) {
        ANSWERED.store(if granted.as_bool() { GRANTED } else { DENIED }, Ordering::Release);
        answer_arrived().notify_waiters();
    }

    fn authorization() -> isize {
        // SAFETY: a class method of AVFoundation that takes a media type.
        unsafe { msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: AVMediaTypeAudio] }
    }

    async fn allowed() -> bool {
        match authorization() {
            AUTHORIZED => return true,
            UNDETERMINED => {}
            _ => return false,
        }
        ANSWERED.store(NO_ANSWER, Ordering::Release);
        // SAFETY: the completion block is static, so it outlives the request.
        unsafe {
            let _: () = msg_send![
                class!(AVCaptureDevice),
                requestAccessForMediaType: AVMediaTypeAudio,
                completionHandler: &raw const ANSWER
            ];
        }
        loop {
            let mut arrived = std::pin::pin!(answer_arrived().notified());
            arrived.as_mut().enable();
            match ANSWERED.load(Ordering::Acquire) {
                GRANTED => return true,
                DENIED => return false,
                _ => arrived.await,
            }
        }
    }

    fn has_device() -> bool {
        // SAFETY: a class method of AVFoundation that returns a device or nil.
        let device: Option<Retained<AnyObject>> =
            unsafe { msg_send![class!(AVCaptureDevice), defaultDeviceWithMediaType: AVMediaTypeAudio] };
        device.is_some()
    }

    #[repr(C)]
    struct StreamDescription {
        sample_rate: f64,
        format: u32,
        flags: u32,
        bytes_per_packet: u32,
        frames_per_packet: u32,
        bytes_per_frame: u32,
        channels_per_frame: u32,
        bits_per_channel: u32,
        reserved: u32,
    }

    #[repr(C)]
    struct QueueBuffer {
        capacity: u32,
        data: *mut c_void,
        size: u32,
        user: *mut c_void,
        packet_capacity: u32,
        packets: *mut c_void,
        packet_count: u32,
    }

    type OnInput = extern "C" fn(*mut c_void, *mut c_void, *mut QueueBuffer, *const c_void, u32, *const c_void);

    #[link(name = "AudioToolbox", kind = "framework")]
    unsafe extern "C" {
        fn AudioQueueNewInput(
            format: *const StreamDescription,
            on_input: OnInput,
            user: *mut c_void,
            run_loop: *const c_void,
            mode: *const c_void,
            flags: u32,
            queue: *mut *mut c_void,
        ) -> i32;
        fn AudioQueueAllocateBuffer(queue: *mut c_void, bytes: u32, buffer: *mut *mut QueueBuffer) -> i32;
        fn AudioQueueEnqueueBuffer(queue: *mut c_void, buffer: *mut QueueBuffer, packets: u32, descriptions: *const c_void) -> i32;
        fn AudioQueueStart(queue: *mut c_void, at: *const c_void) -> i32;
        fn AudioQueueDispose(queue: *mut c_void, now: u8) -> i32;
    }

    const LINEAR_PCM: u32 = u32::from_be_bytes(*b"lpcm");
    const FLOAT_PACKED: u32 = 1 | 8;
    const SAMPLE_BYTES: u32 = size_of::<f32>() as u32;

    struct Queue {
        queue: *mut c_void,
        recording: *const Recording,
    }

    // SAFETY: Audio Queue Services may be called from any thread, and the
    // recording behind the pointer is Sync.
    unsafe impl Send for Queue {}

    impl Queue {
        fn start(recording: Arc<Recording>) -> Result<Self, i32> {
            let format = StreamDescription {
                sample_rate: RATE as f64,
                format: LINEAR_PCM,
                flags: FLOAT_PACKED,
                bytes_per_packet: SAMPLE_BYTES,
                frames_per_packet: 1,
                bytes_per_frame: SAMPLE_BYTES,
                channels_per_frame: 1,
                bits_per_channel: SAMPLE_BYTES * 8,
                reserved: 0,
            };
            let recording = Arc::into_raw(recording);
            let mut queue = std::ptr::null_mut();
            // SAFETY: `recording` stays alive until `Drop` disposed of the
            // queue; without a run loop the queue calls back on its own thread.
            let status = unsafe {
                AudioQueueNewInput(&format, on_input, recording.cast_mut().cast(), std::ptr::null(), std::ptr::null(), 0, &mut queue)
            };
            if status != 0 {
                // SAFETY: no queue holds the pointer made above.
                drop(unsafe { Arc::from_raw(recording) });
                return Err(status);
            }
            let made = Self { queue, recording };
            for _ in 0..BUFFERS {
                let mut buffer = std::ptr::null_mut();
                // SAFETY: the queue is alive and owns its buffers.
                checked(unsafe { AudioQueueAllocateBuffer(queue, BUFFER_FRAMES as u32 * SAMPLE_BYTES, &mut buffer) })?;
                // SAFETY: as above, with the buffer just allocated.
                checked(unsafe { AudioQueueEnqueueBuffer(queue, buffer, 0, std::ptr::null()) })?;
            }
            // SAFETY: the queue is alive; no start time means now.
            checked(unsafe { AudioQueueStart(queue, std::ptr::null()) })?;
            Ok(made)
        }
    }

    impl Drop for Queue {
        fn drop(&mut self) {
            // SAFETY: disposing at once stops the queue and ends its
            // callbacks, after which nothing else holds the recording.
            unsafe {
                AudioQueueDispose(self.queue, 1);
                drop(Arc::from_raw(self.recording));
            }
        }
    }

    fn checked(status: i32) -> Result<(), i32> {
        if status == 0 { Ok(()) } else { Err(status) }
    }

    extern "C" fn on_input(
        user: *mut c_void,
        queue: *mut c_void,
        buffer: *mut QueueBuffer,
        _at: *const c_void,
        _packets: u32,
        _descriptions: *const c_void,
    ) {
        // SAFETY: `user` is the recording the queue was made with, and the
        // queue filled `size` bytes of the buffer with whole f32 samples.
        unsafe {
            let recording = &*user.cast::<Recording>();
            let filled = (*buffer).size as usize / size_of::<f32>();
            recording.push(std::slice::from_raw_parts((*buffer).data.cast::<f32>(), filled));
            if !recording.ended() {
                AudioQueueEnqueueBuffer(queue, buffer, 0, std::ptr::null());
            }
        }
    }
}
