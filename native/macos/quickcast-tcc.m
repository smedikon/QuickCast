#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef struct napi_env__* napi_env;
typedef struct napi_value__* napi_value;
typedef struct napi_callback_info__* napi_callback_info;
typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env env, napi_callback_info info);

typedef struct {
  int nm_version;
  unsigned int nm_flags;
  const char* nm_filename;
  napi_value (*nm_register_func)(napi_env env, napi_value exports);
  const char* nm_modname;
  void* nm_priv;
  void* reserved[4];
} napi_module;

extern void napi_module_register(napi_module* mod);
extern napi_status napi_get_boolean(napi_env env, bool value, napi_value* result);
extern napi_status napi_create_function(
  napi_env env,
  const char* utf8name,
  size_t length,
  napi_callback cb,
  void* data,
  napi_value* result
);
extern napi_status napi_set_named_property(
  napi_env env,
  napi_value object,
  const char* utf8name,
  napi_value value
);

static napi_value PreflightScreenCapture(napi_env env, napi_callback_info info) {
  (void)info;
  bool granted = CGPreflightScreenCaptureAccess();
  napi_value result = NULL;
  napi_get_boolean(env, granted, &result);
  return result;
}

static napi_value RequestScreenCapture(napi_env env, napi_callback_info info) {
  (void)info;
  // Runs in-process inside QuickCast.app so macOS TCC attributes the request to com.quickcast.mac
  // and registers QuickCast.app in System Settings -> Privacy & Security -> Screen & System Audio Recording.
  bool granted = CGRequestScreenCaptureAccess();
  if (!granted) {
    if (@available(macOS 12.3, *)) {
      [SCShareableContent getShareableContentExcludingDesktopWindows:NO
                                                 onScreenWindowsOnly:YES
                                                   completionHandler:^(SCShareableContent* content, NSError* error) {
        (void)content;
        (void)error;
      }];
    }
  }
  napi_value result = NULL;
  napi_get_boolean(env, granted, &result);
  return result;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fnPreflight = NULL;
  napi_value fnRequest = NULL;
  napi_create_function(env, "preflightScreenCapture", (size_t)-1, PreflightScreenCapture, NULL, &fnPreflight);
  napi_create_function(env, "requestScreenCapture", (size_t)-1, RequestScreenCapture, NULL, &fnRequest);
  napi_set_named_property(env, exports, "preflightScreenCapture", fnPreflight);
  napi_set_named_property(env, exports, "requestScreenCapture", fnRequest);
  return exports;
}

static napi_module quickcast_tcc_module = {
  1,
  0,
  __FILE__,
  Init,
  "quickcast_tcc",
  NULL,
  {0}
};

__attribute__((constructor)) static void register_quickcast_tcc(void) {
  napi_module_register(&quickcast_tcc_module);
}
