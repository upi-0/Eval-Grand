(() => {
  // 1. Hide navigator.webdriver
  Object.defineProperty(Navigator.prototype, 'webdriver', {
    get: () => false,
    configurable: true,
  });

  // 2. Remove & hide Selenium / ChromeDriver markers ($cdc_, cdc_, __webdriver_*, etc.)
  const isAutomationKey = (k) => {
    if (typeof k !== 'string') return false;
    return /^(\$?cdc_|__webdriver|__selenium|__driver|__fxdriver|__lastWatir|_Selenium_IDE_Recorder|_selenium|calledSelenium|domAutomation|webdriver)/.test(k);
  };

  const cleanTarget = (obj) => {
    if (!obj) return;
    try {
      for (const k of Object.getOwnPropertyNames(obj)) {
        if (isAutomationKey(k)) {
          try { delete obj[k]; } catch (_) {}
        }
      }
    } catch (_) {}
  };

  cleanTarget(window);
  cleanTarget(document);

  const origKeys = Object.keys;
  Object.keys = function(obj) {
    const keys = origKeys.call(this, obj);
    if (obj === window || obj === document) {
      return keys.filter((k) => !isAutomationKey(k));
    }
    return keys;
  };

  const origGetOwnPropertyNames = Object.getOwnPropertyNames;
  Object.getOwnPropertyNames = function(obj) {
    const keys = origGetOwnPropertyNames.call(this, obj);
    if (obj === window || obj === document) {
      return keys.filter((k) => !isAutomationKey(k));
    }
    return keys;
  };

  const origOwnKeys = Reflect.ownKeys;
  Reflect.ownKeys = function(obj) {
    const keys = origOwnKeys.call(this, obj);
    if (obj === window || obj === document) {
      return keys.filter((k) => !isAutomationKey(k));
    }
    return keys;
  };

  // 3. Spoof WebGL vendor & renderer in both main thread and Web Workers
  const webglPatchSrc = `
    (() => {
      const UNMASKED_VENDOR_WEBGL = 37445;
      const UNMASKED_RENDERER_WEBGL = 37446;
      const SPOOF_VENDOR = 'Google Inc. (NVIDIA)';
      const SPOOF_RENDERER = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)';
      const patchWebGL = (proto) => {
        if (!proto || !proto.getParameter) return;
        const origGetParameter = proto.getParameter;
        proto.getParameter = function(param) {
          if (param === UNMASKED_VENDOR_WEBGL) return SPOOF_VENDOR;
          if (param === UNMASKED_RENDERER_WEBGL) return SPOOF_RENDERER;
          const res = origGetParameter.apply(this, arguments);
          if (typeof res === 'string' && /swiftshader|llvmpipe|subzero/i.test(res)) {
            return param === 7936 ? SPOOF_VENDOR : SPOOF_RENDERER;
          }
          return res;
        };
      };
      if (typeof WebGLRenderingContext !== 'undefined') {
        patchWebGL(WebGLRenderingContext.prototype);
      }
      if (typeof WebGL2RenderingContext !== 'undefined') {
        patchWebGL(WebGL2RenderingContext.prototype);
      }
    })();
  `;

  (new Function(webglPatchSrc))();

  const OrigWorker = window.Worker;
  if (OrigWorker) {
    window.Worker = function(scriptURL, options) {
      try {
        const urlStr = typeof scriptURL === 'string' ? scriptURL : String(scriptURL);
        const absUrl = new URL(urlStr, location.href).href;
        const isModule = options && options.type === 'module';
        const wrapperCode = isModule
          ? webglPatchSrc + '\nimport ' + JSON.stringify(absUrl) + ';'
          : webglPatchSrc + '\nimportScripts(' + JSON.stringify(absUrl) + ');';
        const blob = new Blob([wrapperCode], { type: 'application/javascript' });
        const blobUrl = URL.createObjectURL(blob);
        return new OrigWorker(blobUrl, options);
      } catch (_) {
        return new OrigWorker(scriptURL, options);
      }
    };
    window.Worker.prototype = OrigWorker.prototype;
  }

  // 4. Ensure window.chrome is present
  if (!window.chrome) {
    Object.defineProperty(window, 'chrome', {
      value: { runtime: {} },
      writable: true,
      configurable: true,
    });
  }
})();
