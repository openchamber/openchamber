//! Forwards the app's connection unchanged and adds a blur region to each
//! window that draws no shadow of its own.

use std::{cell::RefCell, rc::Rc};

use wl_proxy::{
    object::{ConcreteObject, Object, ObjectCoreApi, ObjectRcUtils},
    protocols::{
        ObjectInterface,
        ext_background_effect_v1::{
            ext_background_effect_manager_v1::{
                ExtBackgroundEffectManagerV1, ExtBackgroundEffectManagerV1Capability,
                ExtBackgroundEffectManagerV1Handler,
            },
            ext_background_effect_surface_v1::ExtBackgroundEffectSurfaceV1,
        },
        wayland::{
            wl_compositor::WlCompositor,
            wl_display::{WlDisplay, WlDisplayHandler},
            wl_registry::{WlRegistry, WlRegistryHandler},
            wl_surface::WlSurface,
        },
        xdg_shell::{
            xdg_surface::{XdgSurface, XdgSurfaceHandler},
            xdg_toplevel::XdgToplevel,
            xdg_wm_base::{XdgWmBase, XdgWmBaseHandler},
        },
    },
};

/// Objects the proxy binds for itself; the app never learns about them.
#[derive(Default)]
struct OwnGlobals {
    manager: Option<Rc<ExtBackgroundEffectManagerV1>>,
    compositor: Option<Rc<WlCompositor>>,
}
type Shared = Rc<RefCell<OwnGlobals>>;

#[derive(Default)]
pub struct Display {
    own: Option<Shared>,
}
struct OwnRegistry(Shared);
struct Manager;
struct AppRegistry(Shared);
struct WmBase(Shared);
struct Window {
    own: Shared,
    surface: Rc<WlSurface>,
    effect: Option<Rc<ExtBackgroundEffectSurfaceV1>>,
    blurred: Option<(i32, i32)>,
}

impl WlDisplayHandler for Display {
    fn handle_get_registry(&mut self, slf: &Rc<WlDisplay>, registry: &Rc<WlRegistry>) {
        let own = self.own.get_or_insert_with(|| {
            let shared = Shared::default();
            let registry = slf.create_child::<WlRegistry>();
            registry.set_handler(OwnRegistry(shared.clone()));
            slf.send_get_registry(&registry);
            shared
        });
        registry.set_handler(AppRegistry(own.clone()));
        slf.send_get_registry(registry);
    }
}

impl WlRegistryHandler for OwnRegistry {
    fn handle_global(&mut self, slf: &Rc<WlRegistry>, name: u32, interface: ObjectInterface, _version: u32) {
        match interface {
            ExtBackgroundEffectManagerV1::INTERFACE => {
                let manager = slf.state().create_object::<ExtBackgroundEffectManagerV1>(1);
                manager.set_handler(Manager);
                slf.send_bind(name, manager.clone());
                self.0.borrow_mut().manager = Some(manager);
            }
            WlCompositor::INTERFACE => {
                let compositor = slf.state().create_object::<WlCompositor>(1);
                slf.send_bind(name, compositor.clone());
                self.0.borrow_mut().compositor = Some(compositor);
            }
            _ => {}
        }
    }

    fn handle_global_remove(&mut self, _slf: &Rc<WlRegistry>, _name: u32) {}
}

impl ExtBackgroundEffectManagerV1Handler for Manager {
    // A compositor that stops blurring ignores the regions.
    fn handle_capabilities(&mut self, _slf: &Rc<ExtBackgroundEffectManagerV1>, _flags: ExtBackgroundEffectManagerV1Capability) {}
}

impl WlRegistryHandler for AppRegistry {
    fn handle_bind(&mut self, slf: &Rc<WlRegistry>, name: u32, id: Rc<dyn Object>) {
        if id.interface() == XdgWmBase::INTERFACE {
            id.downcast::<XdgWmBase>().set_handler(WmBase(self.0.clone()));
        }
        slf.send_bind(name, id);
    }
}

impl XdgWmBaseHandler for WmBase {
    fn handle_get_xdg_surface(&mut self, slf: &Rc<XdgWmBase>, id: &Rc<XdgSurface>, surface: &Rc<WlSurface>) {
        id.set_handler(Window {
            own: self.0.clone(),
            surface: surface.clone(),
            effect: None,
            blurred: None,
        });
        slf.send_get_xdg_surface(id, surface);
    }
}

impl XdgSurfaceHandler for Window {
    fn handle_get_toplevel(&mut self, slf: &Rc<XdgSurface>, id: &Rc<XdgToplevel>) {
        slf.send_get_toplevel(id);
        if let Some(manager) = &self.own.borrow().manager {
            self.effect = Some(manager.new_send_get_background_effect(&self.surface));
        }
    }

    // The compositor applies the region with the app's next commit, together
    // with the geometry it belongs to.
    fn handle_set_window_geometry(&mut self, slf: &Rc<XdgSurface>, x: i32, y: i32, width: i32, height: i32) {
        slf.send_set_window_geometry(x, y, width, height);
        let Some(effect) = &self.effect else { return };
        // An offset means the app draws a shadow around the window. Those
        // windows (Mini Chat, native dialogs) are opaque.
        let wanted = (x == 0 && y == 0).then_some((width, height));
        if self.blurred == wanted {
            return;
        }
        self.blurred = wanted;
        let own = self.own.borrow();
        let region = wanted.zip(own.compositor.as_ref()).map(|((width, height), compositor)| {
            let region = compositor.new_send_create_region();
            region.send_add(0, 0, width, height);
            region
        });
        effect.send_set_blur_region(region.as_ref());
        if let Some(region) = region {
            region.send_destroy();
        }
    }

    fn handle_destroy(&mut self, slf: &Rc<XdgSurface>) {
        if let Some(effect) = self.effect.take() {
            effect.send_destroy();
        }
        slf.send_destroy();
    }
}
