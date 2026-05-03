import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { UIManager } from './ui-manager.js';
import { AssetLoader } from './asset-loader.js';
import { IKManager } from './ik-manager.js';

class FBXViewerApp {
    constructor() {
        this.canvas = document.getElementById('c');
        this.renderer = new THREE.WebGLRenderer({ antialias: true, canvas: this.canvas, alpha: true });
        this.renderer.setPixelRatio(window.devicePixelRatio);
        this.renderer.setSize(window.innerWidth, window.innerHeight);

        this.scene = new THREE.Scene();
        this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 2000);
        this.camera.position.set(100, 200, 300);

        this.controls = new OrbitControls(this.camera, this.renderer.domElement);
        this.controls.target.set(0, 100, 0);
        this.controls.update();

        // FK Controls
        this.transformControls = new TransformControls(this.camera, this.renderer.domElement);
        this.transformControls.setMode('rotate');
        this.transformControls.setSize(0.7);
        this.transformControls.addEventListener('dragging-changed', (event) => {
            this.controls.enabled = !event.value;
        });
        this.transformControls.addEventListener('mouseUp', () => {
            // Prevent the 'click' event right after a drag from deselecting the bone.
            setTimeout(() => { this.justDragged = false; }, 0);
        });
        this.transformControls.addEventListener('mouseDown', () => {
            this.justDragged = true;
        });

        this.transformControls.addEventListener('objectChange', () => {
             // This event ensures the skeleton helper updates if we rotate a bone.
            if (this.skeletonHelper) {
                this.skeletonHelper.update();
            }
        });

        this.scene.add(this.transformControls);

        this.raycaster = new THREE.Raycaster();
        this.mouse = new THREE.Vector2();

        this.clock = new THREE.Clock();
        this.mixer = null;
        this.actions = new Map();
        this.activeAction = null;

        this.baseModel = null;
        this.loadedModels = [];
        this.skeletonHelper = null;
        this.jointHelpers = null;
        this.jointHelpersMap = new Map();
        this.openPoseKeypointOrder = [
            'Nose', 'Neck', 'RShoulder', 'RElbow', 'RWrist', 'LShoulder', 'LElbow', 'LWrist',
            'RHip', 'RKnee', 'RAnkle', 'LHip', 'LKnee', 'LAnkle', 'REye', 'LEye', 'REar', 'LEar'
        ];
        this.openPoseColors = [
            0xff0000, 0xff5500, 0xffaa00, 0xffff00, 0xaaff00, 0x55ff00, 0x00ff00, 0x00ff55,
            0x00ffaa, 0x00ffff, 0x00aaff, 0x0055ff, 0x0000ff, 0x5500ff, 0xaa00ff, 0xff00ff,
            0xff00aa, 0xff0055
        ].map((hex) => new THREE.Color(hex));
        this.openPoseFallbackColor = new THREE.Color(0xbdbdbd);
        this.selectedBone = null;
        this.justDragged = false;

        this.ui = new UIManager(this);
        this.loader = new AssetLoader(this.ui);

        this.initScene();
        this.animate = this.animate.bind(this);
        requestAnimationFrame(this.animate);

        window.addEventListener('resize', this.onWindowResize.bind(this));
        window.addEventListener('keydown', this.onKeyDown.bind(this));
        this.canvas.addEventListener('click', this.onCanvasClick.bind(this));
        
        this.loadDefaultModel();
    }

    initScene() {
        const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 3);
        hemiLight.position.set(0, 200, 0);
        this.scene.add(hemiLight);

        const dirLight = new THREE.DirectionalLight(0xffffff, 3);
        dirLight.position.set(0, 200, 100);
        dirLight.castShadow = true;
        dirLight.shadow.camera.top = 180;
        dirLight.shadow.camera.bottom = -100;
        dirLight.shadow.camera.left = -120;
        dirLight.shadow.camera.right = 120;
        this.scene.add(dirLight);

        const grid = new THREE.GridHelper(2000, 20, 0x888888, 0x444444);
        this.scene.add(grid);
    }

    async loadDefaultModel() {
        const defaultModelURL = 'https://threejs.org/examples/models/fbx/Samba Dancing.fbx';
        this.ui.showLoader('Loading Default Model...');
        try {
            const fbx = await this.loader.load(defaultModelURL);
            this.addModel(fbx, 'Samba Dancing.fbx');
        } catch (error) {
            console.error('Failed to load default model:', error);
            this.ui.showError('Failed to load default model.');
        } finally {
            this.ui.hideLoader();
        }
    }

    addModel(fbx, name, isBaseModel = true) {
        if (isBaseModel) this.clearScene();

        const model = fbx;
        model.name = name;

        const lightGrey = new THREE.Color(0xcccccc);

        model.traverse((node) => {
            if (node.isMesh) {
                const materials = Array.isArray(node.material) ? node.material : [node.material];
                materials.forEach(material => {
                    if (material && material.map === null) {
                        // Heuristic: If a material was supposed to have a texture but it's missing,
                        // its .map property is often null. We'll change its color to light grey.
                        if ('color' in material) {
                            material.color.set(lightGrey);
                        }
                        // Also disable other maps to avoid rendering issues
                        if ('normalMap' in material) material.normalMap = null;
                        if ('roughnessMap' in material) material.roughnessMap = null;
                        if ('metalnessMap' in material) material.metalnessMap = null;
                        if ('aoMap' in material) material.aoMap = null;
                        if ('emissiveMap' in material) material.emissiveMap = null;
                        material.needsUpdate = true;
                    }
                });
            }
        });

        this.scene.add(model);
        this.loadedModels.push(model);

        if (isBaseModel) {
            this.baseModel = model;
            this.mixer = new THREE.AnimationMixer(model);

            // Initialize IKManager
            let skinnedMesh;
            this.baseModel.traverse(node => {
                if (node.isSkinnedMesh) skinnedMesh = node;
            });
            if (skinnedMesh) {
                this.ikManager = new IKManager(skinnedMesh, this.scene, this.camera, this.renderer.domElement, this.ui, this.controls);
                this.ui.ikAvailable = true;
                this.ui.updateIKInstructions('Enable IK / Show Joints to begin.');
            }
        }

        const animations = fbx.animations;
        animations.forEach(clip => {
            if (!this.actions.has(clip.name)) {
                const action = this.mixer.clipAction(clip);
                this.actions.set(clip.name, action);
            }
        });

        this.ui.updateModelList(this.loadedModels);
        this.ui.updateAnimationList(Array.from(this.actions.keys()));

        if (this.actions.size > 0 && !this.activeAction) {
            this.playAnimation(this.actions.keys().next().value);
        }
    }

    playAnimation(name) {
        if (!this.actions.has(name) || !this.mixer) return;
        
        this.deselectBone();
        if (this.jointHelpers && this.jointHelpers.visible) {
            this.toggleJoints(false); // Hide joints and disable IK
            this.ui.setIKToggleState(false);
        }

        const newAction = this.actions.get(name);
        if (this.activeAction === newAction) return;

        if (this.activeAction) {
            this.activeAction.fadeOut(0.5);
        }

        this.activeAction = newAction;
        this.activeAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.5).play();
        this.ui.updatePlayPauseButton(name);
        this.ui.updateTimeline(this.activeAction);
        this.ui.setActiveAnimation(name);
    }

    togglePlayPause() {
        if (!this.activeAction || !this.mixer) return;
        
        if (this.isPlaying()) {
            this.pause();
        } else {
            this.play();
        }
    }

    play() {
        if (this.mixer) {
            this.mixer.timeScale = 1;
            this.ui.updatePlayPauseButton(true);
            this.deselectBone();
            if (this.jointHelpers && this.jointHelpers.visible) {
                 this.toggleJoints(false); // Hide joints and disable IK
                 this.ui.setIKToggleState(false);
            }
            this.canvas.classList.remove('selectable');
        }
    }

    pause() {
        if (this.mixer) {
            this.mixer.timeScale = 0;
            this.ui.updatePlayPauseButton(false);
            if (this.jointHelpers && this.jointHelpers.visible) {
                 this.canvas.classList.add('selectable');
            }
        }
    }
    
    isPlaying() {
        return this.mixer ? this.mixer.timeScale > 0 : false;
    }

    seek(time) {
        if (this.activeAction) {
            this.activeAction.time = time;
            this.mixer.update(0); // Force update
            this.deselectBone(); // Deselect bone when seeking to avoid confusion
            if (this.jointHelpers && this.jointHelpers.visible) {
                this.toggleJoints(false);
                this.ui.setIKToggleState(false);
            }
        }
    }

    clearScene() {
        this.deselectBone();
        this.loadedModels.forEach(model => this.scene.remove(model));
        if (this.skeletonHelper) this.scene.remove(this.skeletonHelper);
        if (this.jointHelpers) this.scene.remove(this.jointHelpers);
        
        if (this.ikManager) this.ikManager.clear();

        this.loadedModels = [];
        this.baseModel = null;
        this.mixer = null;
        this.actions.clear();
        this.activeAction = null;
        this.skeletonHelper = null;
        this.jointHelpers = null;
        this.jointHelpersMap.clear();
        this.ikManager = null;

        this.ui.reset();
    }
    
    toggleModelVisibility(index, visible) {
        if (this.loadedModels[index]) {
            this.loadedModels[index].visible = visible;
        }
    }

    getOpenPoseKeypointIndexFromBoneName(boneName) {
        if (!boneName) return -1;

        const name = boneName.toLowerCase();
        const hasRight = /(^|[^a-z])(r|right)([^a-z]|$)|_r$|\.r$/.test(name);
        const hasLeft = /(^|[^a-z])(l|left)([^a-z]|$)|_l$|\.l$/.test(name);

        if (name.includes('nose')) return 0;
        if (name.includes('neck')) return 1;
        if (name.includes('eye')) return hasRight ? 14 : hasLeft ? 15 : -1;
        if (name.includes('ear')) return hasRight ? 16 : hasLeft ? 17 : -1;

        if (name.includes('shoulder') || name.includes('arm') && !name.includes('forearm')) {
            return hasRight ? 2 : hasLeft ? 5 : -1;
        }

        if (name.includes('elbow') || name.includes('forearm') || name.includes('lowerarm')) {
            return hasRight ? 3 : hasLeft ? 6 : -1;
        }

        if (name.includes('wrist') || name.includes('hand')) {
            return hasRight ? 4 : hasLeft ? 7 : -1;
        }

        if (name.includes('upleg') || name.includes('thigh') || name.includes('hip')) {
            return hasRight ? 8 : hasLeft ? 11 : -1;
        }

        if (name.includes('knee') || name.includes('calf') || name.includes('shin') || (name.includes('leg') && !name.includes('upleg'))) {
            return hasRight ? 9 : hasLeft ? 12 : -1;
        }

        if (name.includes('ankle') || name.includes('foot') || name.includes('toe')) {
            return hasRight ? 10 : hasLeft ? 13 : -1;
        }

        return -1;
    }

    getOpenPoseColorForBone(bone) {
        const index = this.getOpenPoseKeypointIndexFromBoneName(bone?.name || '');
        return index >= 0 ? this.openPoseColors[index] : this.openPoseFallbackColor;
    }

    applyOpenPoseSkeletonColors() {
        if (!this.skeletonHelper || !this.skeletonHelper.geometry) return;

        const colorAttr = this.skeletonHelper.geometry.getAttribute('color');
        if (!colorAttr) return;

        let segmentIndex = 0;
        this.skeletonHelper.bones.forEach((bone) => {
            if (!bone.parent || !bone.parent.isBone) return;

            const color = this.getOpenPoseColorForBone(bone);
            const start = segmentIndex * 2;
            if (start + 1 < colorAttr.count) {
                colorAttr.setXYZ(start, color.r, color.g, color.b);
                colorAttr.setXYZ(start + 1, color.r, color.g, color.b);
            }
            segmentIndex += 1;
        });

        colorAttr.needsUpdate = true;
    }

    toggleSkeleton(visible) {
        if (visible && this.baseModel && !this.skeletonHelper) {
            this.skeletonHelper = new THREE.SkeletonHelper(this.baseModel);
            this.applyOpenPoseSkeletonColors();
            this.skeletonHelper.visible = true;
            this.scene.add(this.skeletonHelper);
        } else if (this.skeletonHelper) {
            this.skeletonHelper.visible = visible;
        }
    }

    toggleJoints(visible) {
        if (visible && this.baseModel && !this.jointHelpers) {
            this.jointHelpers = new THREE.Group();
            this.jointHelpersMap.clear();

            const geometry = new THREE.SphereGeometry(1.5, 16, 8);

            this.baseModel.traverse((node) => {
                if (node.isBone) {
                    const defaultColor = this.getOpenPoseColorForBone(node);
                    const material = new THREE.MeshBasicMaterial({ color: defaultColor, depthTest: false, depthWrite: false });
                    const joint = new THREE.Mesh(geometry, material);
                    joint.userData.defaultColorHex = defaultColor.getHex();
                    this.jointHelpers.add(joint);
                    this.jointHelpersMap.set(joint, node); // Map mesh to bone
                }
            });
            this.scene.add(this.jointHelpers);
        }

        if (this.jointHelpers) {
            this.jointHelpers.visible = visible;
        }

        if (this.ikManager) {
            this.toggleIK(visible);
        }
        
        if (visible) {
            if (!this.isPlaying()) {
                 this.canvas.classList.add('selectable');
            }
        } else {
             this.deselectBone();
             this.canvas.classList.remove('selectable');
        }
    }

    selectBone(bone, jointHelper) {
        if (this.selectedBone) {
            this.deselectBone();
        }

        this.selectedBone = bone;
        
        // Highlight selected joint helper
        jointHelper.material.color.set(0x00ff00);

        this.transformControls.attach(this.selectedBone);
    }

    deselectBone() {
        if (this.ikManager && this.ikManager.isCreating()) return; // Don't deselect while creating IK chain

        if (this.selectedBone) {
            // Find the corresponding joint helper and reset its color
             for (const [helper, bone] of this.jointHelpersMap.entries()) {
                if (bone === this.selectedBone) {
                    helper.material.color.set(helper.userData.defaultColorHex ?? 0xff00ff);
                    break;
                }
            }
        }
        this.selectedBone = null;
        this.justDragged = false;
        this.transformControls.detach();
    }


    // --- IK Methods ---
    toggleIK(enabled) {
        if (!this.ikManager) return;

        // --- FIX START ---
        // Check if we are trying to disable an already disabled IK manager.
        // This prevents the recursive loop between seek() and toggleIK().
        const alreadyDisabled = !enabled && !this.ikManager.enabled;
        // --- FIX END ---

        if (enabled) {
            if (this.isPlaying()) {
                this.pause();
            }
            this.deselectBone();
        } else {
             if (this.ikManager.isCreating()) {
                this.ikManager.cancelCreation();
            }
        }
        
        this.ikManager.setEnabled(enabled);
        this.ui.updateIKAddButtonState(enabled && this.jointHelpers && this.jointHelpers.visible);

        // if disabling IK, might need to reset model pose
        // --- FIX START ---
        // Only call seek if we are actually changing the state from enabled to disabled.
        if (!enabled && this.activeAction && !alreadyDisabled) {
            this.seek(this.activeAction.time);
        }
        // --- FIX END ---
    }

    startIKCreation() {
        if (!this.ikManager) return;
        this.deselectBone();
        this.ikManager.startCreation();
    }

    removeIKChain(index) {
        if (!this.ikManager) return;
        this.ikManager.removeChain(index);
    }

    animate() {
        requestAnimationFrame(this.animate);
        const delta = this.clock.getDelta();

        if (this.mixer && this.isPlaying()) {
            this.mixer.update(delta);
            if(this.activeAction) {
                this.ui.updateTimelineScrubber(this.activeAction.time);
            }
        } else if (this.ikManager && this.ikManager.enabled) {
            this.ikManager.update();
        }
        
        if (this.jointHelpers && this.jointHelpers.visible) {
            this.jointHelpersMap.forEach((bone, joint) => {
                const worldPosition = bone.getWorldPosition(new THREE.Vector3());
                joint.position.copy(worldPosition);
            });
        }

        this.renderer.render(this.scene, this.camera);
    }
    
    onWindowResize() {
        this.camera.aspect = window.innerWidth / window.innerHeight;
        this.camera.updateProjectionMatrix();
        this.renderer.setSize(window.innerWidth, window.innerHeight);
    }

    onKeyDown(event) {
        if (event.code === 'Space' && !/input|select|textarea/i.test(event.target.tagName)) {
            event.preventDefault();
            this.togglePlayPause();
        }
    }

    onCanvasClick(event) {
        if (this.transformControls.dragging || this.justDragged) {
            return;
        }
        
        if (this.isPlaying() && this.ikManager && this.ikManager.isCreating()) {
            this.ikManager.cancelCreation();
            return;
        }

        this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
        this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

        this.raycaster.setFromCamera(this.mouse, this.camera);
        
        // Let IKManager handle clicks on IK targets first
        if (this.ikManager && this.ikManager.handleClick(this.raycaster)) {
            this.deselectBone(); // Deselect bone if an IK target was clicked
            return;
        }

        if (this.isPlaying() || !this.jointHelpers || !this.jointHelpers.visible) {
             if (this.ikManager && this.ikManager.isCreating()) this.ikManager.cancelCreation();
             return;
        }

        const intersects = this.raycaster.intersectObjects(this.jointHelpers.children);

        if (intersects.length > 0) {
            const jointHelper = intersects[0].object;
            const bone = this.jointHelpersMap.get(jointHelper);
            if (!bone) return;

            // If IKManager is in creation mode, let it handle the joint click
            if (this.ikManager && this.ikManager.isCreating()) {
                this.ikManager.handleJointClick(bone, jointHelper);
            } else {
                 if(this.ikManager) this.ikManager.deselectTarget();
                 this.selectBone(bone, jointHelper);
            }
        } else {
            if (this.ikManager) {
                if(this.ikManager.isCreating()) {
                    this.ikManager.cancelCreation();
                } else {
                    this.ikManager.deselectTarget();
                }
            }
            this.deselectBone();
        }
    }
}

new FBXViewerApp();