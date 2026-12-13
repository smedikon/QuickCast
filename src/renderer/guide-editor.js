(function (global) {
  class GuideModeController {
    constructor(api, showToast, guideSettings = {}, onOpenGuideView = null) {
      this.api = api;
      this.showToast = showToast || (() => {});
      this.settings = {
        aiProvider: 'gemini',
        aiBaseUrl: '',
        aiModel: '',
        duplicateThreshold: 0.025,
        includeNarration: false,
        ...guideSettings
      };
      this.onOpenGuideView = onOpenGuideView;

      this.guides = [];
      this.activeGuide = null;
      this.listMode = 'smart'; // 'smart' | 'raw'
      this.selectedStepId = null;
      this.isCapturing = false;
      this.isDrawingBlur = false;
      this.blurStart = null;
      this.blurDraft = null;
      this.pendingImport = null;
      this.providerCatalog = {};
      this.narrationRecorder = null;
      this.narrationChunks = [];
      this.narrationStream = null;

      this._bindElements();
      this._bindEvents();
    }

    _el(id) {
      return document.getElementById(id);
    }

    _bindElements() {
      this.libraryPane = this._el('guidesLibraryPane');
      this.editorPane = this._el('guideEditorPane');
      this.guidesListEl = this._el('guidesList');
      this.guidesEmptyEl = this._el('guidesEmpty');
      this.searchInput = this._el('guideSearchInput');
      this.startBtn = this._el('guideStartBtn');
      this.captureCaseInput = this._el('guideCaptureCaseIdInput');
      this.narrationToggle = this._el('guideNarrationToggle');
      this.captureStatusEl = this._el('guideCaptureStatusText');

      this.backBtn = this._el('guideBackToLibBtn');
      this.titleInput = this._el('guideTitleInput');
      this.caseIdInput = this._el('guideCaseIdInput');
      this.summaryInput = this._el('guideSummaryInput');
      this.listModeSeg = this._el('guideListModeSeg');
      this.addManualBtn = this._el('guideAddManualBtn');
      this.stepsListEl = this._el('guideStepsList');
      this.stepImageEl = this._el('guideStepImage');
      this.blurCanvas = this._el('guideBlurCanvas');
      this.noImageEl = this._el('guideNoImageState');
      this.stepMetaEl = this._el('guideStepMeta');
      this.toggleBlurBtn = this._el('guideToggleBlurBtn');
      this.clearBlurBtn = this._el('guideClearBlurBtn');
      this.statusBadgeEl = this._el('guideSmartStatusBadge');
    }

    _bindEvents() {
      if (this.searchInput) {
        this.searchInput.addEventListener('input', () => this.refreshLibrary());
      }
      if (this.startBtn) {
        this.startBtn.addEventListener('click', () => this.toggleCapture());
      }
      if (this.backBtn) {
        this.backBtn.addEventListener('click', () => this.showLibrary());
      }
      if (this.titleInput) {
        this.titleInput.addEventListener('change', async () => {
          if (!this.activeGuide || typeof this.api.guideUpdate !== 'function') return;
          const nextTitle = this.titleInput.value.trim() || 'Untitled Guide';
          this.activeGuide = await this.api.guideUpdate(this.activeGuide.id, { title: nextTitle });
          this.refreshLibrary();
        });
      }
      if (this.caseIdInput) {
        this.caseIdInput.addEventListener('change', async () => {
          if (!this.activeGuide || typeof this.api.guideUpdate !== 'function') return;
          this.activeGuide = await this.api.guideUpdate(this.activeGuide.id, { caseId: this.caseIdInput.value.trim() });
        });
      }
      if (this.summaryInput) {
        this.summaryInput.addEventListener('change', async () => {
          if (!this.activeGuide || typeof this.api.guideUpdate !== 'function') return;
          this.activeGuide = await this.api.guideUpdate(this.activeGuide.id, { summary: this.summaryInput.value.trim() });
        });
      }
      if (this.listModeSeg) {
        this.listModeSeg.addEventListener('click', (e) => {
          const btn = e.target && e.target.closest ? e.target.closest('button[data-list-mode]') : null;
          if (!btn) return;
          this.setListMode(btn.dataset.listMode);
        });
      }
      if (this.addManualBtn) {
        this.addManualBtn.addEventListener('click', () => this.addManualStep());
      }
      if (this.toggleBlurBtn) {
        this.toggleBlurBtn.addEventListener('click', () => this._toggleBlurDraw());
      }
      if (this.clearBlurBtn) {
        this.clearBlurBtn.addEventListener('click', () => this._clearStepBlurs());
      }

      this._bindBlurCanvas();
      this._bindSmartAndExportButtons();
      this._bindSettingsEvents();

      if (typeof this.api.onGuideCaptureState === 'function') {
        this.api.onGuideCaptureState((st) => this._onCaptureState(st));
      }
      if (typeof this.api.onGuideCaptureStopped === 'function') {
        this.api.onGuideCaptureStopped((guide) => this._onCaptureStopped(guide));
      }
    }

    _bindBlurCanvas() {
      if (!this.blurCanvas) return;
      const getNorm = (e) => {
        const rect = this.blurCanvas.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        return {
          x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
          y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
        };
      };
      this.blurCanvas.addEventListener('mousedown', (e) => {
        if (!this.isDrawingBlur) return;
        const pt = getNorm(e);
        if (!pt) return;
        this.blurStart = pt;
        this.blurDraft = { x: pt.x, y: pt.y, w: 0, h: 0 };
      });
      this.blurCanvas.addEventListener('mousemove', (e) => {
        if (!this.isDrawingBlur || !this.blurStart) return;
        const pt = getNorm(e);
        if (!pt) return;
        this.blurDraft = {
          x: Math.min(this.blurStart.x, pt.x),
          y: Math.min(this.blurStart.y, pt.y),
          w: Math.abs(pt.x - this.blurStart.x),
          h: Math.abs(pt.y - this.blurStart.y)
        };
        this._drawBlurDraft();
      });
      this.blurCanvas.addEventListener('mouseup', async () => {
        if (!this.isDrawingBlur || !this.blurStart) return;
        const draft = this.blurDraft;
        this.blurStart = null;
        this.blurDraft = null;
        this._toggleBlurDraw(false);
        if (draft && draft.w > 0.02 && draft.h > 0.02 && this.activeGuide && this.selectedStepId) {
          const step = this._getCurrentSteps().find((s) => s.id === this.selectedStepId);
          if (!step || typeof this.api.guideUpdateStepBlur !== 'function') return;
          const regions = [
            ...(step.redactionRegions || []),
            { id: `blur-${Date.now()}`, x: Number(draft.x.toFixed(4)), y: Number(draft.y.toFixed(4)), w: Number(draft.w.toFixed(4)), h: Number(draft.h.toFixed(4)) }
          ];
          this.activeGuide = await this.api.guideUpdateStepBlur(this.activeGuide.id, step.id, regions);
          this.renderEditor();
          this.showToast('Blur region applied to step screenshot.');
        }
      });
    }

    _drawBlurDraft() {
      if (!this.blurCanvas || !this.blurCanvas.getContext) return;
      const ctx = this.blurCanvas.getContext('2d');
      const w = this.blurCanvas.width || 640;
      const h = this.blurCanvas.height || 400;
      ctx.clearRect(0, 0, w, h);
      if (this.blurDraft) {
        ctx.fillStyle = 'rgba(21, 37, 56, 0.6)';
        ctx.strokeStyle = 'rgba(104, 181, 250, 0.9)';
        ctx.lineWidth = 2;
        ctx.fillRect(this.blurDraft.x * w, this.blurDraft.y * h, this.blurDraft.w * w, this.blurDraft.h * h);
        ctx.strokeRect(this.blurDraft.x * w, this.blurDraft.y * h, this.blurDraft.w * w, this.blurDraft.h * h);
      }
    }

    _toggleBlurDraw(force) {
      if (this.listMode !== 'smart') return;
      this.isDrawingBlur = force !== undefined ? Boolean(force) : !this.isDrawingBlur;
      if (this.blurCanvas) this.blurCanvas.classList.toggle('drawing', this.isDrawingBlur);
      if (this.toggleBlurBtn) this.toggleBlurBtn.textContent = this.isDrawingBlur ? 'Cancel blur' : 'Draw blur';
      if (!this.isDrawingBlur && this.blurCanvas && this.blurCanvas.getContext) {
        this.blurCanvas.getContext('2d').clearRect(0, 0, this.blurCanvas.width || 640, this.blurCanvas.height || 400);
      }
    }

    async _clearStepBlurs() {
      if (!this.activeGuide || !this.selectedStepId || this.listMode !== 'smart') return;
      if (typeof this.api.guideUpdateStepBlur !== 'function') return;
      this.activeGuide = await this.api.guideUpdateStepBlur(this.activeGuide.id, this.selectedStepId, []);
      this.renderEditor();
      this.showToast('Cleared blur regions on step.');
    }

    _bindSmartAndExportButtons() {
      const bind = (id, fn) => {
        const el = this._el(id);
        if (el) el.addEventListener('click', fn);
      };
      bind('guideRunLocalBtn', () => this.runLocalProcess());
      bind('guideExportBundleBtn', () => this.exportPromptBundle());
      bind('guideImportBundleBtn', () => this.previewPromptImport());
      bind('guideRunApiBtn', () => this.runApiProcess());
      bind('guideImportCancelBtn', () => {
        this.pendingImport = null;
        this._el('guideImportModal').classList.add('hidden');
      });
      bind('guideImportApplyBtn', () => this.confirmPromptImport());

      bind('guideExportHtmlBtn', () => this._runExport('guideExportHtml', 'HTML guide exported.'));
      bind('guideExportPdfBtn', () => this._runExport('guideExportPdf', 'PDF guide exported.'));
      bind('guideExportZipBtn', () => this._runExport('guideExportMarkdownZip', 'Markdown (.zip) guide exported.'));
      bind('guideExportSkillBtn', () => this.openSkillModal());
      bind('guideSkillCancelBtn', () => this._el('guideSkillModal').classList.add('hidden'));
      bind('guideSkillExportConfirmBtn', () => this.confirmSkillExport());
    }

    _bindSettingsEvents() {
      const provSel = this._el('guideAiProviderSelect');
      const baseInput = this._el('guideAiBaseUrlInput');
      const modelInput = this._el('guideAiModelInput');
      const dupInput = this._el('guideDupThresholdInput');
      const keyInput = this._el('guideAiKeyInput');
      const saveKeyBtn = this._el('guideAiSaveKeyBtn');
      const testKeyBtn = this._el('guideAiTestKeyBtn');
      const clearKeyBtn = this._el('guideAiClearKeyBtn');
      const helpLink = this._el('guideAiHelpLink');

      if (provSel) {
        provSel.addEventListener('change', async () => {
          const p = provSel.value;
          const meta = this.providerCatalog[p];
          if (meta) {
            if (baseInput) baseInput.value = meta.defaultBaseUrl || '';
            if (modelInput) modelInput.value = meta.defaultModel || '';
          }
          await this._saveGuideSettings({
            aiProvider: p,
            aiBaseUrl: baseInput ? baseInput.value.trim() : '',
            aiModel: modelInput ? modelInput.value.trim() : ''
          });
          await this.syncSettingsUI();
        });
      }
      if (baseInput) {
        baseInput.addEventListener('change', () => this._saveGuideSettings({ aiBaseUrl: baseInput.value.trim() }));
      }
      if (modelInput) {
        modelInput.addEventListener('change', () => this._saveGuideSettings({ aiModel: modelInput.value.trim() }));
      }
      if (dupInput) {
        dupInput.addEventListener('change', () => {
          const val = Math.max(0.001, Math.min(0.5, Number(dupInput.value) || 0.025));
          dupInput.value = String(val);
          this._saveGuideSettings({ duplicateThreshold: val });
        });
      }
      if (saveKeyBtn) {
        saveKeyBtn.addEventListener('click', async () => {
          if (typeof this.api.guideSetApiKey !== 'function') return;
          const p = (provSel && provSel.value) || this.settings.aiProvider || 'gemini';
          try {
            const res = await this.api.guideSetApiKey(p, keyInput ? keyInput.value : '');
            if (keyInput) keyInput.value = '';
            this.showToast(res && res.hasKey ? 'API key saved to OS Keychain.' : 'API key cleared.');
            await this.syncSettingsUI();
          } catch (err) {
            this.showToast(err.message);
          }
        });
      }
      if (clearKeyBtn) {
        clearKeyBtn.addEventListener('click', async () => {
          if (typeof this.api.guideClearApiKey !== 'function') return;
          const p = (provSel && provSel.value) || this.settings.aiProvider || 'gemini';
          await this.api.guideClearApiKey(p);
          if (keyInput) keyInput.value = '';
          this.showToast('API key removed from OS Keychain.');
          await this.syncSettingsUI();
        });
      }
      if (testKeyBtn) {
        testKeyBtn.addEventListener('click', async () => {
          if (typeof this.api.guideTestApiKey !== 'function') return;
          const p = (provSel && provSel.value) || this.settings.aiProvider || 'gemini';
          const statusEl = this._el('guideAiKeyStatus');
          if (statusEl) statusEl.textContent = 'Testing key...';
          const res = await this.api.guideTestApiKey({
            provider: p,
            baseUrl: baseInput ? baseInput.value.trim() : '',
            model: modelInput ? modelInput.value.trim() : '',
            apiKey: keyInput ? keyInput.value.trim() : ''
          });
          if (statusEl) {
            statusEl.textContent = res && res.ok ? 'Key verified.' : (res && res.error) || 'Key test failed.';
          }
        });
      }
      if (helpLink) {
        helpLink.addEventListener('click', () => {
          const p = (provSel && provSel.value) || this.settings.aiProvider || 'gemini';
          const meta = this.providerCatalog[p];
          if (meta && meta.keyPageUrl && typeof this.api.guideOpenProviderKeyPage === 'function') {
            this.api.guideOpenProviderKeyPage(meta.keyPageUrl);
          }
        });
      }
      if (this.narrationToggle) {
        this.narrationToggle.addEventListener('change', () => {
          this._saveGuideSettings({ includeNarration: Boolean(this.narrationToggle.checked) });
        });
      }
    }

    async _saveGuideSettings(patch) {
      this.settings = { ...this.settings, ...patch };
      if (typeof this.api.updateSettings === 'function') {
        await this.api.updateSettings({ guideMode: this.settings });
      }
    }

    async init() {
      if (typeof this.api.guideGetProviderHelp === 'function') {
        this.providerCatalog = (await this.api.guideGetProviderHelp()) || {};
      }
      await this.syncSettingsUI();
      await this.refreshLibrary();
    }

    async syncSettingsUI() {
      const provSel = this._el('guideAiProviderSelect');
      const baseInput = this._el('guideAiBaseUrlInput');
      const modelInput = this._el('guideAiModelInput');
      const dupInput = this._el('guideDupThresholdInput');
      const helpLink = this._el('guideAiHelpLink');
      const helpStepsEl = this._el('guideAiHelpSteps');
      const keyStatusEl = this._el('guideAiKeyStatus');

      const p = this.settings.aiProvider || (provSel && provSel.value) || 'gemini';
      if (provSel) provSel.value = p;
      const meta = this.providerCatalog[p];
      if (baseInput) baseInput.value = this.settings.aiBaseUrl || (meta && meta.defaultBaseUrl) || '';
      if (modelInput) modelInput.value = this.settings.aiModel || (meta && meta.defaultModel) || '';
      if (dupInput) dupInput.value = String(this.settings.duplicateThreshold || 0.025);
      if (this.narrationToggle) this.narrationToggle.checked = Boolean(this.settings.includeNarration);

      if (p === 'openai-compatible') {
        if (helpLink) helpLink.classList.add('hidden');
        if (helpStepsEl) {
          helpStepsEl.textContent = 'Enter your endpoint Base URL, model name, and API key. Usage is billed directly to your provider.';
        }
      } else if (meta) {
        if (helpLink) {
          helpLink.classList.remove('hidden');
          helpLink.title = `${meta.helpSteps.join(' ')} (${meta.billingNotice})`;
        }
        if (helpStepsEl) {
          helpStepsEl.textContent = `${meta.helpSteps.join(' ')} ${meta.billingNotice}`;
        }
      }
      if (keyStatusEl && typeof this.api.guideGetApiKeyStatus === 'function') {
        const st = await this.api.guideGetApiKeyStatus(p);
        if (!st.encryptionAvailable) {
          keyStatusEl.textContent = 'OS keychain encryption unavailable on this machine.';
        } else {
          keyStatusEl.textContent = st.hasKey ? 'Key saved in OS Keychain.' : 'No key saved (Route A local cleanup is active by default).';
        }
      }
    }

    async refreshLibrary() {
      if (typeof this.api.guideList !== 'function') return;
      const query = this.searchInput ? this.searchInput.value.trim() : '';
      this.guides = (await this.api.guideList(query)) || [];
      this.renderLibrary();
    }

    renderLibrary() {
      if (!this.guidesListEl) return;
      this.guidesListEl.innerHTML = '';
      if (this.guidesEmptyEl) {
        this.guidesEmptyEl.classList.toggle('hidden', this.guides.length > 0);
      }
      for (const g of this.guides) {
        const row = document.createElement('div');
        row.className = 'guide-library-row';
        const stepsCount = Array.isArray(g.smartSteps) ? g.smartSteps.length : (g.rawSteps || []).length;
        const rawCount = (g.rawSteps || []).length;
        const appStr = g.sourceApp ? ` · ${g.sourceApp}` : '';
        const dateStr = g.updatedAt ? ` · ${String(g.updatedAt).slice(0, 10)}` : '';
        row.innerHTML = `
          <div>
            <div class="guide-library-title"></div>
            <div class="helper-text mono-readout"></div>
          </div>
          <div class="row-inline">
            <button class="btn-sm btn-primary btn-open" type="button">Open</button>
            <button class="btn-sm btn-rename" type="button">Rename</button>
            <button class="btn-sm btn-dup" type="button">Duplicate</button>
            <button class="btn-sm btn-danger-outline btn-del" type="button">Delete</button>
          </div>
        `;
        row.querySelector('.guide-library-title').textContent = g.title || 'Untitled Guide';
        row.querySelector('.helper-text').textContent = `${stepsCount} steps (${rawCount} raw clicks)${appStr}${dateStr}`;
        row.querySelector('.btn-open').addEventListener('click', () => this.openGuide(g.id));
        row.querySelector('.btn-rename').addEventListener('click', async () => {
          const next = global.prompt ? global.prompt('Rename guide:', g.title) : null;
          if (!next || !next.trim()) return;
          await this.api.guideRename(g.id, next.trim());
          await this.refreshLibrary();
        });
        row.querySelector('.btn-dup').addEventListener('click', async () => {
          await this.api.guideDuplicate(g.id);
          await this.refreshLibrary();
          this.showToast('Guide duplicated.');
        });
        row.querySelector('.btn-del').addEventListener('click', async () => {
          if (global.confirm && !global.confirm(`Delete "${g.title}" permanently?`)) return;
          await this.api.guideDelete(g.id);
          if (this.activeGuide && this.activeGuide.id === g.id) {
            this.showLibrary();
          }
          await this.refreshLibrary();
          this.showToast('Guide deleted.');
        });
        this.guidesListEl.appendChild(row);
      }
    }

    async toggleCapture() {
      if (this.isCapturing) {
        await this.stopCapture();
      } else {
        await this.startCapture();
      }
    }

    async startCapture() {
      if (typeof this.api.guideStartCapture !== 'function') return;
      const caseId = this.captureCaseInput ? this.captureCaseInput.value.trim() : '';
      const includeNarration = Boolean(this.narrationToggle && this.narrationToggle.checked);
      if (includeNarration && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
        try {
          this.narrationStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          this.narrationChunks = [];
          this.narrationRecorder = new MediaRecorder(this.narrationStream);
          this.narrationRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) this.narrationChunks.push(ev.data);
          };
          this.narrationRecorder.start(1000);
        } catch {
          this.narrationRecorder = null;
        }
      }
      try {
        await this.api.guideStartCapture({ title: 'New Guide', caseId });
        this.isCapturing = true;
        if (this.startBtn) this.startBtn.textContent = 'Stop Guide Capture';
      } catch (err) {
        this.showToast(err.message);
      }
    }

    async stopCapture() {
      if (typeof this.api.guideStopCapture !== 'function') return;
      const finished = await this.api.guideStopCapture();
      await this._finalizeNarration(finished && finished.id);
    }

    async _finalizeNarration(guideId) {
      if (!this.narrationRecorder) return;
      const rec = this.narrationRecorder;
      this.narrationRecorder = null;
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 2000);
        rec.onstop = () => { clearTimeout(timer); resolve(); };
        try { rec.stop(); } catch { clearTimeout(timer); resolve(); }
      });
      if (this.narrationStream) {
        this.narrationStream.getTracks().forEach((t) => t.stop());
        this.narrationStream = null;
      }
      if (guideId && this.narrationChunks.length > 0 && typeof this.api.guideSaveNarration === 'function') {
        const blob = new Blob(this.narrationChunks, { type: 'audio/webm' });
        const buf = await blob.arrayBuffer();
        await this.api.guideSaveNarration(guideId, new Uint8Array(buf));
      }
      this.narrationChunks = [];
    }

    _onCaptureState(st) {
      if (!st) return;
      this.isCapturing = st.status === 'recording' || st.status === 'paused';
      if (this.startBtn) {
        this.startBtn.textContent = this.isCapturing ? 'Stop Guide Capture' : 'Start Guide Capture';
      }
      if (this.captureStatusEl) {
        this.captureStatusEl.textContent = this.isCapturing
          ? `${st.status === 'paused' ? 'Paused' : 'Capturing'} · ${st.clickCount || 0} clicks`
          : 'Ready';
      }
      if (st.warning) {
        this.showToast(st.warning);
      }
    }

    async _onCaptureStopped(guide) {
      this.isCapturing = false;
      if (this.startBtn) this.startBtn.textContent = 'Start Guide Capture';
      if (this.captureStatusEl) this.captureStatusEl.textContent = 'Ready';
      if (guide && guide.id) {
        await this._finalizeNarration(guide.id);
        await this.refreshLibrary();
        await this.openGuide(guide.id);
        if (typeof this.onOpenGuideView === 'function') this.onOpenGuideView();
      }
    }

    showLibrary() {
      if (this.editorPane) this.editorPane.classList.add('hidden');
      if (this.libraryPane) this.libraryPane.classList.remove('hidden');
    }

    async openGuide(guideId) {
      if (typeof this.api.guideGet !== 'function') return;
      const g = await this.api.guideGet(guideId);
      if (!g) return;
      this.activeGuide = g;
      const steps = this._getCurrentSteps();
      this.selectedStepId = steps[0] ? steps[0].id : null;
      if (this.libraryPane) this.libraryPane.classList.add('hidden');
      if (this.editorPane) this.editorPane.classList.remove('hidden');
      await this.renderEditor();
    }

    setListMode(mode) {
      this.listMode = mode === 'raw' ? 'raw' : 'smart';
      if (this.listModeSeg && this.listModeSeg.querySelectorAll) {
        this.listModeSeg.querySelectorAll('button[data-list-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.listMode === this.listMode);
        });
      }
      const steps = this._getCurrentSteps();
      if (!steps.some((s) => s.id === this.selectedStepId)) {
        this.selectedStepId = steps[0] ? steps[0].id : null;
      }
      return this.renderEditor();
    }

    _getCurrentSteps() {
      if (!this.activeGuide) return [];
      if (this.listMode === 'raw') return this.activeGuide.rawSteps || [];
      return Array.isArray(this.activeGuide.smartSteps)
        ? this.activeGuide.smartSteps
        : (this.activeGuide.rawSteps || []);
    }

    async renderEditor() {
      if (!this.activeGuide) return;
      const g = this.activeGuide;
      if (this.titleInput) this.titleInput.value = g.title || '';
      if (this.caseIdInput) this.caseIdInput.value = g.caseId || '';
      if (this.summaryInput) this.summaryInput.value = g.summary || '';

      if (this.statusBadgeEl) {
        if (!g.smartSource) {
          this.statusBadgeEl.textContent = 'Not processed';
        } else if (g.smartSource.route === 'local') {
          this.statusBadgeEl.textContent = 'Local heuristics';
        } else if (g.smartSource.route === 'prompt') {
          this.statusBadgeEl.textContent = 'Prompt bundle';
        } else {
          this.statusBadgeEl.textContent = `API · ${g.smartSource.provider || 'AI'}`;
        }
      }

      const steps = this._getCurrentSteps();
      const smartCount = Array.isArray(g.smartSteps) ? g.smartSteps.length : (g.rawSteps || []).length;
      const rawCount = (g.rawSteps || []).length;
      if (this.listModeSeg && this.listModeSeg.querySelectorAll) {
        this.listModeSeg.querySelectorAll('button[data-list-mode]').forEach((b) => {
          if (b.dataset.listMode === 'smart') b.textContent = `Smart Steps (${smartCount})`;
          else if (b.dataset.listMode === 'raw') b.textContent = `All Clicks (${rawCount})`;
        });
      }
      const isReadOnly = this.listMode === 'raw';
      if (this.addManualBtn) this.addManualBtn.classList.toggle('hidden', isReadOnly);
      if (this.toggleBlurBtn) this.toggleBlurBtn.classList.toggle('hidden', isReadOnly);
      if (this.clearBlurBtn) this.clearBlurBtn.classList.toggle('hidden', isReadOnly);

      const renderSeq = (this._renderSeq = (this._renderSeq || 0) + 1);
      const guideAssets = !isReadOnly && typeof this.api.guideListAssets === 'function'
        ? ((await this.api.guideListAssets(g.id)) || [])
        : [];
      if (renderSeq !== this._renderSeq) return;

      if (this.stepsListEl) {
        this.stepsListEl.innerHTML = '';
        for (let i = 0; i < steps.length; i += 1) {
          const step = steps[i];
          const card = document.createElement('div');
          card.className = `guide-step-card${step.id === this.selectedStepId ? ' selected' : ''}`;
          card.dataset.stepId = step.id;
          if (!isReadOnly) {
            card.draggable = true;
            card.addEventListener('dragstart', (e) => {
              this._dragStepId = step.id;
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', step.id);
              }
            });
            card.addEventListener('dragover', (e) => {
              e.preventDefault();
            });
            card.addEventListener('drop', async (e) => {
              e.preventDefault();
              const fromId = this._dragStepId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
              this._dragStepId = null;
              if (!fromId || fromId === step.id || typeof this.api.guideReorderSteps !== 'function') return;
              const ids = steps.map((s) => s.id);
              const fromIdx = ids.indexOf(fromId);
              const toIdx = ids.indexOf(step.id);
              if (fromIdx === -1 || toIdx === -1) return;
              const [moved] = ids.splice(fromIdx, 1);
              ids.splice(toIdx, 0, moved);
              this.activeGuide = await this.api.guideReorderSteps(g.id, ids);
              await this.renderEditor();
            });
          }
          card.innerHTML = `
            <div class="guide-step-thumb-wrap"><img class="guide-step-thumb hidden" alt=""></div>
            <div class="guide-step-body">
              <div class="row-inline" style="justify-content:space-between;">
                <div class="row-inline">
                  <span class="guide-step-num">${i + 1}</span>
                  <span class="helper-text mono-readout step-app"></span>
                </div>
                <div class="row-inline step-actions"></div>
              </div>
              ${isReadOnly
                ? '<div class="guide-raw-title"></div><div class="helper-text mono-readout raw-meta-sub">Read-only raw click</div>'
                : '<input class="step-title-input" type="text" placeholder="Step title"><textarea class="step-desc-input" rows="2" placeholder="Step description"></textarea>'}
            </div>
          `;
          card.addEventListener('click', (e) => {
            if (e.target && ['INPUT', 'TEXTAREA', 'BUTTON', 'SELECT'].includes(e.target.tagName)) return;
            this.selectedStepId = step.id;
            this.renderEditor();
          });

          const appEl = card.querySelector('.step-app');
          const tsLabel = isReadOnly && typeof step.timestampMs === 'number'
            ? `${(step.timestampMs / 1000).toFixed(1)}s`
            : '';
          appEl.textContent = [
            step.appName,
            tsLabel,
            isReadOnly && step.elementLabel ? step.elementLabel : '',
            step.redacted ? 'Redacted' : ''
          ].filter(Boolean).join(' · ');

          if (isReadOnly) {
            const rawTitleEl = card.querySelector('.guide-raw-title');
            if (rawTitleEl) rawTitleEl.textContent = step.title || step.rawTitle || '';
          } else {
            const titleEl = card.querySelector('.step-title-input');
            titleEl.value = step.title || step.rawTitle || '';
            titleEl.addEventListener('change', () => this._updateStepField(step.id, 'title', titleEl.value));

            const descEl = card.querySelector('.step-desc-input');
            descEl.value = step.description || '';
            descEl.addEventListener('change', () => this._updateStepField(step.id, 'description', descEl.value));
          }

          const actionsEl = card.querySelector('.step-actions');
          if (!isReadOnly && actionsEl) {
            const upBtn = document.createElement('button');
            upBtn.className = 'btn-sm';
            upBtn.textContent = 'Up';
            upBtn.disabled = i === 0;
            upBtn.addEventListener('click', () => this._moveStep(i, -1));

            const downBtn = document.createElement('button');
            downBtn.className = 'btn-sm';
            downBtn.textContent = 'Down';
            downBtn.disabled = i === steps.length - 1;
            downBtn.addEventListener('click', () => this._moveStep(i, 1));

            const delBtn = document.createElement('button');
            delBtn.className = 'btn-sm btn-danger-outline';
            delBtn.textContent = 'Remove';
            delBtn.addEventListener('click', () => this.deleteSmartStep(step.id));

            actionsEl.appendChild(upBtn);
            actionsEl.appendChild(downBtn);
            actionsEl.appendChild(delBtn);
          }

          if (!isReadOnly && step.type === 'manual') {
            const assetSelect = document.createElement('select');
            assetSelect.className = 'step-asset-select';
            const noneOpt = document.createElement('option');
            noneOpt.value = '';
            noneOpt.textContent = 'Text only (no image)';
            assetSelect.appendChild(noneOpt);
            for (const rel of guideAssets) {
              const opt = document.createElement('option');
              opt.value = rel;
              opt.textContent = rel.replace(/^assets\//, '');
              assetSelect.appendChild(opt);
            }
            assetSelect.value = step.imagePath || '';
            assetSelect.addEventListener('change', async () => {
              await this._updateStepField(step.id, 'imagePath', assetSelect.value || null);
              await this.renderEditor();
            });
            const bodyEl = card.querySelector('.guide-step-body');
            if (bodyEl) bodyEl.appendChild(assetSelect);
          }

          if (step.imagePath && typeof this.api.guideResolveAssetUrl === 'function') {
            const imgEl = card.querySelector('.guide-step-thumb');
            this.api.guideResolveAssetUrl(g.id, step.imagePath).then((url) => {
              if (url && imgEl) {
                imgEl.src = `${url}?t=${Date.now()}`;
                imgEl.classList.remove('hidden');
              }
            }).catch(() => {});
          }
          this.stepsListEl.appendChild(card);
        }
      }

      await this._renderSelectedStepPreview();
    }

    async _renderSelectedStepPreview() {
      const step = this._getCurrentSteps().find((s) => s.id === this.selectedStepId);
      if (!step || !step.imagePath || typeof this.api.guideResolveAssetUrl !== 'function') {
        if (this.stepImageEl) this.stepImageEl.classList.add('hidden');
        if (this.noImageEl) this.noImageEl.classList.remove('hidden');
        if (this.stepMetaEl) this.stepMetaEl.textContent = step ? (step.type === 'manual' ? 'Manual step' : 'No image') : '';
        return;
      }
      const url = await this.api.guideResolveAssetUrl(this.activeGuide.id, step.imagePath);
      if (this.stepImageEl && url) {
        this.stepImageEl.src = `${url}?t=${Date.now()}`;
        this.stepImageEl.classList.remove('hidden');
      }
      if (this.noImageEl) this.noImageEl.classList.add('hidden');
      if (this.stepMetaEl) {
        const parts = [step.appName, step.windowTitle, step.elementLabel ? `Element: ${step.elementLabel}` : null].filter(Boolean);
        this.stepMetaEl.textContent = parts.join(' · ');
      }
    }

    async _updateStepField(stepId, field, value) {
      if (!this.activeGuide || this.listMode !== 'smart') return;
      const list = Array.isArray(this.activeGuide.smartSteps) ? [...this.activeGuide.smartSteps] : [];
      const idx = list.findIndex((s) => s.id === stepId);
      if (idx === -1) return;
      const normalized = value === null ? null : String(value || '').trim();
      list[idx] = { ...list[idx], [field]: normalized };
      this.activeGuide = await this.api.guideUpdate(this.activeGuide.id, { smartSteps: list });
    }

    async _moveStep(index, delta) {
      if (!this.activeGuide || typeof this.api.guideReorderSteps !== 'function') return;
      const list = [...this._getCurrentSteps()];
      const target = index + delta;
      if (target < 0 || target >= list.length) return;
      const [moved] = list.splice(index, 1);
      list.splice(target, 0, moved);
      this.activeGuide = await this.api.guideReorderSteps(this.activeGuide.id, list.map((s) => s.id));
      this.renderEditor();
    }

    async deleteSmartStep(stepId) {
      if (!this.activeGuide || typeof this.api.guideDeleteSmartStep !== 'function') return;
      this.activeGuide = await this.api.guideDeleteSmartStep(this.activeGuide.id, stepId);
      if (this.selectedStepId === stepId) {
        const next = this._getCurrentSteps()[0];
        this.selectedStepId = next ? next.id : null;
      }
      this.renderEditor();
    }

    async addManualStep() {
      if (!this.activeGuide || typeof this.api.guideAddManualStep !== 'function') return;
      this.activeGuide = await this.api.guideAddManualStep(this.activeGuide.id, {
        title: 'New manual step',
        description: 'Describe what to do in this step.'
      });
      this.renderEditor();
    }

    async runLocalProcess() {
      if (!this.activeGuide || typeof this.api.guideProcessLocal !== 'function') return;
      this.activeGuide = await this.api.guideProcessLocal(this.activeGuide.id);
      this.setListMode('smart');
      this.showToast('Local smart steps updated.');
    }

    async exportPromptBundle() {
      if (!this.activeGuide || typeof this.api.guideExportPromptBundle !== 'function') return;
      const res = await this.api.guideExportPromptBundle(this.activeGuide.id);
      if (res && !res.cancelled) {
        this.showToast('AI prompt bundle exported.');
      }
    }

    async previewPromptImport() {
      if (!this.activeGuide || typeof this.api.guidePreviewPromptImport !== 'function') return;
      const res = await this.api.guidePreviewPromptImport(this.activeGuide.id);
      if (!res || res.cancelled) return;
      if (!res.ok) {
        this.showToast(res.error || 'Invalid smart steps JSON.');
        return;
      }
      this.pendingImport = res.validated;
      const summaryEl = this._el('guideImportSummary');
      const diffEl = this._el('guideImportDiffList');
      if (summaryEl) {
        summaryEl.textContent = `Kept ${res.preview.keptCount} steps, dropped ${res.preview.droppedCount} steps. Summary: ${res.preview.summary}`;
      }
      if (diffEl) {
        diffEl.innerHTML = '';
        for (const ch of res.preview.changes || []) {
          const row = document.createElement('div');
          row.className = 'perm-row';
          row.textContent = `${ch.stepId}: ${ch.newTitle}`;
          diffEl.appendChild(row);
        }
      }
      this._el('guideImportModal').classList.remove('hidden');
    }

    async confirmPromptImport() {
      if (!this.activeGuide || !this.pendingImport || typeof this.api.guideApplyPromptImport !== 'function') return;
      this.activeGuide = await this.api.guideApplyPromptImport(this.activeGuide.id, this.pendingImport);
      this.pendingImport = null;
      this._el('guideImportModal').classList.add('hidden');
      this.setListMode('smart');
      this.showToast('Imported smart steps applied.');
    }

    async runApiProcess() {
      if (!this.activeGuide || typeof this.api.guideProcessApi !== 'function') return;
      this.showToast('Running AI enhancement...');
      const res = await this.api.guideProcessApi(this.activeGuide.id);
      if (res && res.guide) this.activeGuide = res.guide;
      if (res && res.ok) {
        this.setListMode('smart');
        this.showToast('Smart steps enhanced via API.');
      } else {
        this.renderEditor();
        this.showToast((res && res.error) || 'AI enhancement failed; basic steps preserved.');
      }
    }

    async _runExport(method, successMsg) {
      if (!this.activeGuide || typeof this.api[method] !== 'function') return;
      const res = await this.api[method](this.activeGuide.id);
      if (res && !res.cancelled) {
        this.showToast(successMsg);
      }
    }

    async openSkillModal() {
      if (!this.activeGuide || typeof this.api.guideGetSkillDefaults !== 'function') return;
      const defs = await this.api.guideGetSkillDefaults(this.activeGuide.id);
      this._el('guideSkillNameInput').value = defs.name || '';
      this._el('guideSkillDescInput').value = defs.description || '';
      this._el('guideSkillTriggersInput').value = (defs.triggers || []).join('\n');
      this._el('guideSkillPreInput').value = (defs.preconditions || []).join('\n');
      this._el('guideSkillPostInput').value = (defs.postconditions || []).join('\n');
      this._el('guideSkillModal').classList.remove('hidden');
    }

    async confirmSkillExport() {
      if (!this.activeGuide || typeof this.api.guideExportSkillMd !== 'function') return;
      const splitLines = (id) => this._el(id).value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const overrides = {
        name: this._el('guideSkillNameInput').value.trim(),
        description: this._el('guideSkillDescInput').value.trim(),
        triggers: splitLines('guideSkillTriggersInput'),
        preconditions: splitLines('guideSkillPreInput'),
        postconditions: splitLines('guideSkillPostInput')
      };
      this._el('guideSkillModal').classList.add('hidden');
      const res = await this.api.guideExportSkillMd(this.activeGuide.id, overrides);
      if (res && !res.cancelled) {
        this.showToast('SKILL.md exported.');
      }
    }
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { GuideModeController };
  }
  if (global) {
    global.GuideModeController = GuideModeController;
  }
})(typeof window !== 'undefined' ? window : globalThis);
