import { effect, Picker, untracked } from "nsh";
import type { PickedFile } from "nsh";

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

export type AttachmentPickerInputHandle = {
  click: () => Promise<void>;
};

export type AttachmentPickerInputObjectRef = { current: AttachmentPickerInputHandle | null };

type AttachmentPickerInputRef =
  | AttachmentPickerInputObjectRef
  | ((handle: AttachmentPickerInputHandle | null) => void | (() => void))
  | null;

type AttachmentPickerChangeEvent = {
  target: { files: readonly File[] };
  currentTarget: { files: readonly File[] };
  oversizedFiles: readonly Pick<PickedFile, "name" | "type" | "size">[];
};

export type AttachmentPickerInputProps = {
  ref: AttachmentPickerInputRef;
  onChange: (event: AttachmentPickerChangeEvent) => void | Promise<void>;
  camera?: boolean;
  captureAttachmentTarget?: () => () => boolean;
};

export function AttachmentPickerInput(props: AttachmentPickerInputProps) {
  let picking = false;

  effect(() => {
    const ref = props.ref;
    if (!ref) return;

    let active = true;
    const handle: AttachmentPickerInputHandle = {
      async click() {
        if (!active || picking) return;
        const isCurrentTarget = props.captureAttachmentTarget?.();
        picking = true;
        let files: File[];
        let oversizedFiles: AttachmentPickerChangeEvent["oversizedFiles"] = [];
        try {
          if (props.camera) {
            const [image] = await Picker.pickImages({ multiple: false, format: "current", capture: true });
            files = image ? [image.file] : [];
          } else {
            const picked = await Picker.pickFiles({ multiple: true, maxSize: MAX_ATTACHMENT_BYTES });
            files = picked.flatMap(({ file }) => file ? [file] : []);
            oversizedFiles = picked.filter(({ status }) => status === "tooLarge");
          }
        } catch (error) {
          if (active && isCurrentTarget?.() !== false) throw error;
          return;
        } finally {
          picking = false;
        }

        if (!active || isCurrentTarget?.() === false) return;
        if (files.length === 0 && oversizedFiles.length === 0) return;
        const selection = { files };
        await props.onChange({ target: selection, currentTarget: selection, oversizedFiles });
      },
    };

    if ("current" in ref) {
      ref.current = handle;
      return () => {
        active = false;
        if (ref.current === handle) ref.current = null;
      };
    }

    const detach = untracked(() => ref(handle));
    return () => {
      active = false;
      if (detach) detach();
      else ref(null);
    };
  });

  return null;
}
