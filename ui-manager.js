export class UIManager {
    constructor(app) {
        this.app = app;
        this.dom = {
            loaderOverlay: document.getElementById('loader-overlay'),
            loaderText: document.getElementById('loader-text'),

            // Menu/Dialog elements
            menuBtn: document.getElementById('menu-btn'),
            
            mainMenu: document.getElementById('main-menu'),
            closeMainMenuBtn: document.getElementById('close-main-menu-btn'),
            openLoadModelDialogBtn: document.getElementById('open-load-model-dialog-btn'),
            openLoadAnimDialogBtn: document.getElementById('open-load-anim-dialog-btn'),

            loadModelDialog: document.getElementById('load-model-dialog'),
            closeLoadModelDialogBtn: document.getElementById('close-load-model-dialog-btn'),
            
            loadAnimDialog: document.getElementById('load-anim-dialog'),
            closeLoadAnimDialogBtn: document.getElementById('close-load-anim-dialog-btn'),

            modelUrlInput: document.getElementById('model-url-input'),
            loadModelUrlBtn: document.getElementById('load-model-url-btn'),
            modelFileInput: document.getElementById('model-file-input'),
            animUrlInput: document.getElementById('anim-url-input'),
            loadAnimUrlBtn: document.getElementById('load-anim-url-btn'),
            animFileInput: document.getElementById('anim-file-input'),
            clearSceneBtn: document.getElementById('clear-scene-btn'),
            modelList: document.getElementById('model-list'),
            skeletonToggle: document.getElementById('skeleton-toggle'),
            jointsToggle: document.getElementById('joints-toggle'),
            animationSelect: document.getElementById('animation-select'),
            playPauseBtn: document.getElementById('play-pause-btn'),
            currentTime: document.getElementById('current-time'),
            timelineSlider: document.getElementById('timeline-slider'),
            durationTime: document.getElementById('duration-time'),

            // IK Panel
            ikToggle: document.getElementById('ik-toggle'), // This will be null now, but we'll leave it to avoid breaking other things if referenced. Code using it will be removed.
            addIkChainBtn: document.getElementById('add-ik-chain-btn'),
            ikInstructions: document.getElementById('ik-instructions'),
            ikChainList: document.getElementById('ik-chain-list'),
        };
        this.playIcon = '▶';
        this.pauseIcon = '⏸';

        this.createBackdrop();
        this.initEventListeners();
        this.ikAvailable = false;
    }

    createBackdrop() {
        this.dom.backdrop = document.createElement('div');
        this.dom.backdrop.id = 'dialog-backdrop';
        document.body.appendChild(this.dom.backdrop);
    }

    initEventListeners() {
        // Menu / Dialog controls
        this.dom.menuBtn.addEventListener('click', () => this.showDialog(this.dom.mainMenu));
        this.dom.closeMainMenuBtn.addEventListener('click', () => this.hideAllDialogs());
        this.dom.openLoadModelDialogBtn.addEventListener('click', () => {
            this.hideDialog(this.dom.mainMenu, false);
            this.showDialog(this.dom.loadModelDialog);
        });
        this.dom.openLoadAnimDialogBtn.addEventListener('click', () => {
            this.hideDialog(this.dom.mainMenu, false);
            this.showDialog(this.dom.loadAnimDialog);
        });

        this.dom.closeLoadModelDialogBtn.addEventListener('click', () => this.hideAllDialogs());
        this.dom.closeLoadAnimDialogBtn.addEventListener('click', () => this.hideAllDialogs());
        this.dom.backdrop.addEventListener('click', () => this.hideAllDialogs());

        // Load buttons
        this.dom.loadModelUrlBtn.addEventListener('click', () => this.loadModelFromUrl(true));
        this.dom.loadAnimUrlBtn.addEventListener('click', () => this.loadModelFromUrl(false));
        this.dom.modelFileInput.addEventListener('change', (e) => this.loadModelFromFile(e, true));
        this.dom.animFileInput.addEventListener('change', (e) => this.loadModelFromFile(e, false));

        // Scene control
        this.dom.clearSceneBtn.addEventListener('click', () => {
            this.app.clearScene();
            this.hideAllDialogs();
        });

        // Helpers
        this.dom.skeletonToggle.addEventListener('change', (e) => this.app.toggleSkeleton(e.target.checked));
        this.dom.jointsToggle.addEventListener('change', (e) => this.app.toggleJoints(e.target.checked));
        
        // IK controls
        // this.dom.ikToggle.addEventListener('change', (e) => this.app.toggleIK(e.target.checked)); // REMOVED
        this.dom.addIkChainBtn.addEventListener('click', () => this.app.startIKCreation());

        // Animation controls
        this.dom.animationSelect.addEventListener('change', (e) => this.app.playAnimation(e.target.value));
        this.dom.playPauseBtn.addEventListener('click', () => this.app.togglePlayPause());
        this.dom.timelineSlider.addEventListener('input', (e) => this.app.seek(parseFloat(e.target.value)));

        // Pause animation when user starts seeking. It will remain paused on release.
        this.dom.timelineSlider.addEventListener('mousedown', () => {
            if (this.app.isPlaying()) {
                this.app.pause();
            }
        });
    }

    showDialog(dialogElement) {
        dialogElement.classList.add('visible');
        this.dom.backdrop.classList.add('visible');
    }

    hideDialog(dialogElement, hideBackdrop = true) {
        dialogElement.classList.remove('visible');
        if (hideBackdrop) {
            this.dom.backdrop.classList.remove('visible');
        }
    }

    hideAllDialogs() {
        this.hideDialog(this.dom.mainMenu, false);
        this.hideDialog(this.dom.loadModelDialog, false);
        this.hideDialog(this.dom.loadAnimDialog, true); // Last one hides backdrop
    }

    async loadModelFromUrl(isBaseModel) {
        const input = isBaseModel ? this.dom.modelUrlInput : this.dom.animUrlInput;
        const url = input.value.trim();
        if (!url) return;
        
        this.hideAllDialogs();
        this.showLoader(`Loading from URL...`);
        try {
            const fbx = await this.app.loader.load(url);
            this.app.addModel(fbx, url.split('/').pop(), isBaseModel);
            input.value = '';
        } catch (error) {
            console.error('Failed to load model from URL:', error);
            this.showError(`Failed to load: ${url}`);
        } finally {
            this.hideLoader();
        }
    }

    async loadModelFromFile(event, isBaseModel) {
        const file = event.target.files[0];
        if (!file) return;
        
        this.hideAllDialogs();
        this.showLoader(`Loading ${file.name}...`);
        try {
            const fbx = await this.app.loader.load(file);
            this.app.addModel(fbx, file.name, isBaseModel);
        } catch (error) {
            console.error('Failed to load model from file:', error);
            this.showError(`Failed to load: ${file.name}`);
        } finally {
            this.hideLoader();
            event.target.value = ''; // Reset file input
        }
    }

    updateModelList(models) {
        this.dom.modelList.innerHTML = '';
        if (models.length === 0) {
            this.dom.modelList.innerHTML = '<p class="empty-list-text">No models loaded.</p>';
            return;
        }

        models.forEach((model, index) => {
            const item = document.createElement('div');
            item.className = 'model-item';
            
            const name = document.createElement('span');
            name.className = 'model-item-name';
            name.textContent = model.name;

            const toggle = document.createElement('input');
            toggle.type = 'checkbox';
            toggle.className = 'toggle-switch';
            toggle.checked = model.visible;
            toggle.addEventListener('change', (e) => this.app.toggleModelVisibility(index, e.target.checked));
            
            item.appendChild(name);
            item.appendChild(toggle);
            this.dom.modelList.appendChild(item);
        });
    }

    updateAnimationList(animationNames) {
        this.dom.animationSelect.innerHTML = '';
        if (animationNames.length === 0) {
            this.dom.animationSelect.innerHTML = '<option>No animations loaded</option>';
            this.dom.animationSelect.disabled = true;
            this.dom.playPauseBtn.disabled = true;
            this.dom.timelineSlider.disabled = true;
            return;
        }

        animationNames.forEach(name => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            this.dom.animationSelect.appendChild(option);
        });
        
        this.dom.animationSelect.disabled = false;
        this.dom.playPauseBtn.disabled = false;
        this.dom.timelineSlider.disabled = false;
    }

    setActiveAnimation(name) {
        this.dom.animationSelect.value = name;
    }

    updatePlayPauseButton(isPlaying) {
        this.dom.playPauseBtn.textContent = isPlaying ? this.pauseIcon : this.playIcon;
    }

    updateTimeline(action) {
        if (!action) return;
        const duration = action.getClip().duration;
        this.dom.timelineSlider.max = duration;
        this.dom.durationTime.textContent = this.formatTime(duration);
    }
    
    updateTimelineScrubber(time) {
        this.dom.timelineSlider.value = time;
        this.dom.currentTime.textContent = this.formatTime(time);
    }

    formatTime(time) {
        const minutes = Math.floor(time / 60);
        const seconds = Math.floor(time % 60);
        return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
    }
    
    reset() {
        this.updateModelList([]);
        this.updateAnimationList([]);
        this.dom.skeletonToggle.checked = false;
        this.dom.jointsToggle.checked = false;
        this.updateTimelineScrubber(0);
        this.dom.durationTime.textContent = '00:00';
        this.updateIKChainList([]);
        this.updateIKInstructions('Load a model with a skeleton to use IK.');
        this.dom.addIkChainBtn.disabled = true;
        this.ikAvailable = false;
    }

    showLoader(text) {
        this.dom.loaderText.textContent = text;
        this.dom.loaderOverlay.classList.add('visible');
    }

    hideLoader() {
        this.dom.loaderOverlay.classList.remove('visible');
    }

    showError(message) {
        alert(message); // Simple error display
    }

    // --- IK UI Methods ---
    setIKToggleEnabled(enabled) {
        this.dom.ikToggle.disabled = !enabled;
    }

    setIKToggleState(checked) {
        // We now control this via the joints toggle
        this.dom.jointsToggle.checked = checked;
    }
    
    updateIKAddButtonState(enabled) {
        this.dom.addIkChainBtn.disabled = !enabled;
        if (enabled) {
           this.updateIKInstructions('Ready to create IK chains.');
        } else if (this.ikAvailable) {
            if (this.app.isPlaying()) {
                 this.updateIKInstructions('Pause animation to enable IK.');
            } else if (!this.app.ikManager || !this.app.ikManager.enabled){
                 this.updateIKInstructions('Enable IK / Show Joints to begin.');
            }
        }
    }

    updateIKInstructions(text) {
        this.dom.ikInstructions.textContent = text;
    }

    updateIKChainList(chains) {
        this.dom.ikChainList.innerHTML = '';
        if (chains.length === 0) {
            this.dom.ikChainList.innerHTML = '<p class="empty-list-text">No IK chains created.</p>';
            return;
        }

        chains.forEach((chain, index) => {
            const item = document.createElement('div');
            item.className = 'ik-chain-item';

            const name = document.createElement('span');
            name.className = 'ik-chain-name';
            name.textContent = `Chain ${index + 1}: ${chain.effectorBone.name} → ${chain.rootBone.name}`;
            
            const deleteBtn = document.createElement('button');
            deleteBtn.textContent = 'Delete';
            deleteBtn.onclick = () => this.app.removeIKChain(index);

            item.appendChild(name);
            item.appendChild(deleteBtn);
            this.dom.ikChainList.appendChild(item);
        });
    }
}