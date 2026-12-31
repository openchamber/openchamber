//! Whether the compositor offers background blur right now.

use std::{cell::Cell, rc::Rc};

use wl_proxy::{
    object::{ConcreteObject, ObjectCoreApi},
    protocols::{
        ObjectInterface,
        ext_background_effect_v1::ext_background_effect_manager_v1::{
            ExtBackgroundEffectManagerV1, ExtBackgroundEffectManagerV1Capability,
            ExtBackgroundEffectManagerV1Handler,
        },
        wayland::{
            wl_callback::{WlCallback, WlCallbackHandler},
            wl_registry::{WlRegistry, WlRegistryHandler},
        },
    },
    state::State,
};

use crate::BASELINE;

struct Globals(Rc<Cell<bool>>);
struct Manager(Rc<Cell<bool>>);
struct Done(Rc<Cell<bool>>);

pub fn compositor_can_blur() -> bool {
    let Ok(state) = State::builder(BASELINE).build() else {
        return false;
    };
    let blur = Rc::new(Cell::new(false));
    let display = state.display();
    let registry = display.new_send_get_registry();
    registry.set_handler(Globals(blur.clone()));
    // The first round trip lists the globals, the second brings the
    // capabilities of the manager bound during the first.
    for _ in 0..2 {
        let done = Rc::new(Cell::new(false));
        let callback = display.new_send_sync();
        callback.set_handler(Done(done.clone()));
        while !done.get() {
            if state.dispatch_blocking().is_err() || !state.is_not_destroyed() {
                return false;
            }
        }
    }
    blur.get()
}

impl WlRegistryHandler for Globals {
    fn handle_global(&mut self, slf: &Rc<WlRegistry>, name: u32, interface: ObjectInterface, _version: u32) {
        if interface == ExtBackgroundEffectManagerV1::INTERFACE {
            let manager = slf.state().create_object::<ExtBackgroundEffectManagerV1>(1);
            manager.set_handler(Manager(self.0.clone()));
            slf.send_bind(name, manager);
        }
    }

    fn handle_global_remove(&mut self, _slf: &Rc<WlRegistry>, _name: u32) {}
}

impl ExtBackgroundEffectManagerV1Handler for Manager {
    fn handle_capabilities(&mut self, _slf: &Rc<ExtBackgroundEffectManagerV1>, flags: ExtBackgroundEffectManagerV1Capability) {
        self.0.set(flags.contains(ExtBackgroundEffectManagerV1Capability::BLUR));
    }
}

impl WlCallbackHandler for Done {
    fn handle_done(&mut self, _slf: &Rc<WlCallback>, _data: u32) {
        self.0.set(true);
    }
}
