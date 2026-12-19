#import <Cocoa/Cocoa.h>
#include <node_api.h>

@interface OCBackdropPanel : NSPanel
@end

@implementation OCBackdropPanel
- (BOOL)canBecomeKeyWindow { return NO; }
- (BOOL)canBecomeMainWindow { return NO; }
- (void)ownerClosed:(NSNotification *)notification {
  [notification.object removeChildWindow:self];
  [self orderOut:nil];
}
@end

static OCBackdropPanel *backdropFor(NSWindow *owner) {
  for (NSWindow *panel in owner.childWindows) {
    if ([panel isKindOfClass:OCBackdropPanel.class]) return (OCBackdropPanel *)panel;
  }
  return nil;
}

static OCBackdropPanel *createBackdrop(NSWindow *owner) {
  OCBackdropPanel *panel = [[OCBackdropPanel alloc] initWithContentRect:owner.frame
      styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
      backing:NSBackingStoreBuffered defer:NO];
  panel.releasedWhenClosed = NO;
  panel.appearance = owner.appearance;
  panel.level = owner.level;
  panel.hidesOnDeactivate = NO;
  panel.opaque = NO;
  panel.backgroundColor = NSColor.clearColor;
  panel.hasShadow = NO;
  panel.ignoresMouseEvents = YES;
  panel.excludedFromWindowsMenu = YES;
  panel.accessibilityElement = NO;
  panel.collectionBehavior = NSWindowCollectionBehaviorTransient |
      NSWindowCollectionBehaviorIgnoresCycle | NSWindowCollectionBehaviorFullScreenAuxiliary;
  return panel;
}

static void addStrip(OCBackdropPanel *panel, NSRect rect, CGFloat radius) {
  NSVisualEffectView *effect = [[NSVisualEffectView alloc] initWithFrame:rect];
  effect.material = NSVisualEffectMaterialSidebar;
  effect.blendingMode = NSVisualEffectBlendingModeBehindWindow;
  effect.state = NSVisualEffectStateActive;
  const NSRect outline = NSOffsetRect(panel.contentView.bounds, -rect.origin.x, -rect.origin.y);
  effect.maskImage = [NSImage imageWithSize:rect.size flipped:NO drawingHandler:^BOOL(NSRect bounds) {
    [NSColor.blackColor setFill];
    [[NSBezierPath bezierPathWithRoundedRect:outline xRadius:radius yRadius:radius] fill];
    return YES;
  }];
  [panel.contentView addSubview:effect];
}

// Only main supplies the NSView handle. Rectangles are local to that window,
// in points from its top left; never accept absolute display coordinates.
static napi_value update(napi_env env, napi_callback_info info) {
  size_t argc = 2, bytes = 0, count = 0;
  napi_value args[2], result;
  void *handle = nullptr, *data = nullptr;
  napi_typedarray_type type;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 2 ||
      napi_get_buffer_info(env, args[0], &handle, &bytes) != napi_ok || bytes != sizeof(void *) ||
      napi_get_typedarray_info(env, args[1], &type, &count, &data, nullptr, nullptr) != napi_ok ||
      type != napi_int32_array || count % 4 || count > 64 || !NSThread.isMainThread) {
    napi_throw_type_error(env, nullptr, "Invalid vibrancy geometry");
    return nullptr;
  }
  NSView *view = (__bridge NSView *)*static_cast<void **>(handle);
  NSWindow *owner = view.window;
  const auto *points = static_cast<const int32_t *>(data);
  bool ok = owner != nil;
  OCBackdropPanel *panel = nil;
  @try {
    // Empty geometry is a temporary return to Electron's full-window blur.
    // Keep the child ordered so window switchers don't see another window open.
    panel = backdropFor(owner);
    if (panel) {
      panel.contentView.subviews = @[];
      if (count && !NSEqualRects(panel.frame, owner.frame)) {
        [panel setFrame:owner.frame display:NO];
      }
    } else if (ok && count) {
      panel = createBackdrop(owner);
    }
    if (count && !panel) ok = false;
    NSSize size = owner.frame.size;
    CGFloat radius = NSProcessInfo.processInfo.operatingSystemVersion.majorVersion >= 26 ? 18 : 10;
    for (size_t i = 0; ok && i < count; i += 4) {
      CGFloat x = points[i], y = points[i + 1], width = points[i + 2], height = points[i + 3];
      if (x < 0 || y < 0 || width <= 0 || height <= 0 || x + width > size.width || y + height > size.height) {
        ok = false;
        break;
      }
      addStrip(panel, NSMakeRect(x, size.height - y - height, width, height), radius);
    }
    // Electron only clears the NSWindow backing at creation with vibrancy.
    // A later setBackgroundColor clears Chromium but leaves this layer opaque.
    if (ok && count && owner.backgroundColor.alphaComponent == 1) {
      owner.backgroundColor = [NSColor colorWithWhite:0 alpha:0.001];
    }
    if (ok && panel && !panel.parentWindow) {
      [NSNotificationCenter.defaultCenter addObserver:panel selector:@selector(ownerClosed:)
          name:NSWindowWillCloseNotification object:owner];
      [owner addChildWindow:panel ordered:NSWindowBelow];
    }
  } @catch (NSException *exception) {
    ok = false;
  }
  if (!ok) panel.contentView.subviews = @[];
  napi_get_boolean(env, ok, &result);
  return result;
}

static napi_value setAppearance(napi_env env, napi_callback_info info) {
  size_t argc = 2, bytes = 0;
  napi_value args[2], result;
  void *handle = nullptr;
  int32_t mode;
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 2 ||
      napi_get_buffer_info(env, args[0], &handle, &bytes) != napi_ok || bytes != sizeof(void *) ||
      napi_get_value_int32(env, args[1], &mode) != napi_ok || !NSThread.isMainThread) {
    napi_throw_type_error(env, nullptr, "Invalid window appearance");
    return nullptr;
  }
  NSView *view = (__bridge NSView *)*static_cast<void **>(handle);
  NSWindow *owner = view.window;
  NSAppearance *appearance = mode == 0 ? nil : [NSAppearance appearanceNamed:
      mode == 1 ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua];
  owner.appearance = appearance;
  backdropFor(owner).appearance = appearance;
  napi_get_undefined(env, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value function;
  napi_create_function(env, "update", NAPI_AUTO_LENGTH, update, nullptr, &function);
  napi_value appearance;
  napi_create_function(env, "setAppearance", NAPI_AUTO_LENGTH, setAppearance, nullptr, &appearance);
  napi_set_named_property(env, function, "setAppearance", appearance);
  return function;
}
