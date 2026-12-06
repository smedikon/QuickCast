#import <Foundation/Foundation.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#include <dispatch/dispatch.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>

typedef struct napi_env__* napi_env;
typedef struct napi_value__* napi_value;
typedef struct napi_callback_info__* napi_callback_info;
typedef struct napi_deferred__* napi_deferred;
typedef struct napi_async_work__* napi_async_work;
typedef int napi_status;
typedef napi_value (*napi_callback)(napi_env env, napi_callback_info info);
typedef void (*napi_async_execute_callback)(napi_env env, void* data);
typedef void (*napi_async_complete_callback)(napi_env env, napi_status status, void* data);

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
extern napi_status napi_create_object(napi_env env, napi_value* result);
extern napi_status napi_create_int32(napi_env env, int32_t value, napi_value* result);
extern napi_status napi_create_string_utf8(
  napi_env env,
  const char* str,
  size_t length,
  napi_value* result
);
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
extern napi_status napi_create_promise(
  napi_env env,
  napi_deferred* deferred,
  napi_value* promise
);
extern napi_status napi_resolve_deferred(
  napi_env env,
  napi_deferred deferred,
  napi_value resolution
);
extern napi_status napi_create_async_work(
  napi_env env,
  napi_value async_resource,
  napi_value async_resource_name,
  napi_async_execute_callback execute,
  napi_async_complete_callback complete,
  void* data,
  napi_async_work* result
);
extern napi_status napi_delete_async_work(napi_env env, napi_async_work work);
extern napi_status napi_queue_async_work(napi_env env, napi_async_work work);

@interface QuickCastSckProbe : NSObject
@property (nonatomic, strong) dispatch_semaphore_t semaphore;
@property (atomic, assign) BOOL completed;
@property (atomic, assign) int32_t errorCode;
@end

@implementation QuickCastSckProbe
- (instancetype)init {
  self = [super init];
  if (self) {
    _semaphore = dispatch_semaphore_create(0);
    _completed = NO;
    _errorCode = 0;
  }
  return self;
}
@end

typedef struct {
  napi_deferred deferred;
  napi_async_work work;
  bool granted;
  bool shouldWaitSck;
  void* probeRef; // CFBridgingRetain'd QuickCastSckProbe*
} ScreenRequestAsyncContext;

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

static void ExecuteScreenRequestWait(napi_env env, void* data) {
  (void)env;
  ScreenRequestAsyncContext* ctx = (ScreenRequestAsyncContext*)data;
  if (!ctx || !ctx->shouldWaitSck || !ctx->probeRef) {
    return;
  }
  QuickCastSckProbe* probe = (__bridge QuickCastSckProbe*)ctx->probeRef;
  // Wait on libuv worker thread (never blocks Electron's main AppKit RunLoop) for
  // ScreenCaptureKit's XPC round-trip to replayd/tccd, bounded to 2.5 seconds.
  dispatch_semaphore_wait(probe.semaphore, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(2500LL * NSEC_PER_MSEC)));
}

static void CompleteScreenRequestWait(napi_env env, napi_status status, void* data) {
  (void)status;
  ScreenRequestAsyncContext* ctx = (ScreenRequestAsyncContext*)data;
  if (!ctx) return;

  bool sckCompleted = false;
  int32_t sckErrorCode = 0;
  if (ctx->probeRef) {
    QuickCastSckProbe* probe = (__bridge_transfer QuickCastSckProbe*)ctx->probeRef;
    ctx->probeRef = NULL;
    sckCompleted = probe.completed ? true : false;
    sckErrorCode = probe.errorCode;
  }

  napi_value obj = NULL;
  napi_value vGranted = NULL;
  napi_value vCompleted = NULL;
  napi_value vErrorCode = NULL;
  napi_create_object(env, &obj);
  napi_get_boolean(env, ctx->granted, &vGranted);
  napi_get_boolean(env, sckCompleted, &vCompleted);
  napi_create_int32(env, sckErrorCode, &vErrorCode);
  napi_set_named_property(env, obj, "granted", vGranted);
  napi_set_named_property(env, obj, "sckCompleted", vCompleted);
  napi_set_named_property(env, obj, "sckErrorCode", vErrorCode);

  napi_resolve_deferred(env, ctx->deferred, obj);
  napi_delete_async_work(env, ctx->work);
  free(ctx);
}

static napi_value RequestScreenCaptureAsync(napi_env env, napi_callback_info info) {
  (void)info;
  napi_deferred deferred = NULL;
  napi_value promise = NULL;
  napi_create_promise(env, &deferred, &promise);

  bool granted = CGRequestScreenCaptureAccess();
  ScreenRequestAsyncContext* ctx = (ScreenRequestAsyncContext*)calloc(1, sizeof(ScreenRequestAsyncContext));
  ctx->deferred = deferred;
  ctx->granted = granted;
  ctx->shouldWaitSck = false;
  ctx->probeRef = NULL;

  if (!granted) {
    if (@available(macOS 12.3, *)) {
      QuickCastSckProbe* probe = [[QuickCastSckProbe alloc] init];
      ctx->shouldWaitSck = true;
      ctx->probeRef = (void*)CFBridgingRetain(probe);
      [SCShareableContent getShareableContentExcludingDesktopWindows:NO
                                                 onScreenWindowsOnly:YES
                                                   completionHandler:^(SCShareableContent* content, NSError* error) {
        (void)content;
        probe.errorCode = error ? (int32_t)error.code : 0;
        probe.completed = YES;
        dispatch_semaphore_signal(probe.semaphore);
      }];
    }
  }

  napi_value resourceName = NULL;
  napi_create_string_utf8(env, "quickcast_tcc_sck_wait", (size_t)-1, &resourceName);
  napi_create_async_work(
    env,
    NULL,
    resourceName,
    ExecuteScreenRequestWait,
    CompleteScreenRequestWait,
    ctx,
    &ctx->work
  );
  napi_queue_async_work(env, ctx->work);
  return promise;
}

static napi_value Init(napi_env env, napi_value exports) {
  napi_value fnPreflight = NULL;
  napi_value fnRequest = NULL;
  napi_value fnRequestAsync = NULL;
  napi_create_function(env, "preflightScreenCapture", (size_t)-1, PreflightScreenCapture, NULL, &fnPreflight);
  napi_create_function(env, "requestScreenCapture", (size_t)-1, RequestScreenCapture, NULL, &fnRequest);
  napi_create_function(env, "requestScreenCaptureAsync", (size_t)-1, RequestScreenCaptureAsync, NULL, &fnRequestAsync);
  napi_set_named_property(env, exports, "preflightScreenCapture", fnPreflight);
  napi_set_named_property(env, exports, "requestScreenCapture", fnRequest);
  napi_set_named_property(env, exports, "requestScreenCaptureAsync", fnRequestAsync);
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
