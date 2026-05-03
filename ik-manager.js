import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { CCDIKSolver } from 'three/addons/animation/CCDIKSolver.js';

/**
 * Manages Inverse Kinematics (IK) for a skinned mesh.
 * This implementation creates dedicated "target" bones within the skeleton
 * for the CCDIKSolver to use, and controls them with external Object3D helpers.
 */
export class IKManager {
    constructor(skinnedMesh, scene, camera, domElement, ui, orbitControls) {
        this.skinnedMesh = skinnedMesh;
        this.scene = scene;
        this.camera = camera;
        this.domElement = domElement;
        this.ui = ui;
        this.orbitControls = orbitControls;

        this.solver = new CCDIKSolver(this.skinnedMesh);
        this.chains = []; // Holds all IK chain data { ikData, targetHelper, effectorBone, rootBone, targetBone }

        this.creationState = 'none'; // 'selecting_effector', 'selecting_root'
        this.tempEffector = null;

        this.targetControls = new TransformControls(this.camera, this.domElement);
        this.targetControls.setMode('translate');
        this.targetControls.setSize(0.8);
        this.targetControls.addEventListener('dragging-changed', (event) => {
            this.orbitControls.enabled = !event.value;
        });
        this.scene.add(this.targetControls);

        this.enabled = false;
    }

    // --- State Management ---

    setEnabled(enabled) {
        this.enabled = enabled;
        if (enabled) {
            this.enableTargets();
            this.skinnedMesh.skeleton.pose(); // Reset to T-pose for IK manipulation
        } else {
            this.disableTargets();
        }
    }

    isCreating() {
        return this.creationState !== 'none';
    }

    startCreation() {
        if (!this.enabled) return;
        this.cancelCreation();
        this.deselectTarget();
        this.creationState = 'selecting_effector';
        this.ui.updateIKInstructions('1. Click the END joint of the chain (e.g., hand, foot).');
        this.disableTargets();
    }

    cancelCreation() {
        if (!this.isCreating()) return;
        this.creationState = 'none';
        this.tempEffector = null;
        this.ui.updateIKInstructions('Ready to create IK chains.');
        if (this.enabled) {
            this.enableTargets();
        }
    }

    clear() {
        this.cancelCreation();
        while (this.chains.length > 0) {
            this.removeChain(0);
        }
    }

    // --- User Interaction ---

    handleJointClick(bone) {
        if (!this.isCreating()) return;

        if (this.creationState === 'selecting_effector') {
            this.tempEffector = bone;
            this.creationState = 'selecting_root';
            this.ui.updateIKInstructions('2. Click the ROOT joint of the chain (e.g., shoulder, hip).');
        } else if (this.creationState === 'selecting_root') {
            const rootBone = bone;
            this.addChain(this.tempEffector, rootBone);
            this.cancelCreation(); // End creation process
        }
    }

    handleClick(raycaster) {
        if (!this.enabled) return false;

        const targets = this.chains.map(c => c.targetHelper);
        if (targets.length === 0) return false;

        const intersects = raycaster.intersectObjects(targets);
        if (intersects.length > 0) {
            this.selectTarget(intersects[0].object);
            return true; // Click was handled
        }
        return false;
    }

    // --- Chain Management ---

    addChain(effectorBone, rootBone) {
        const skeleton = this.skinnedMesh.skeleton;
        const effectorIndex = skeleton.bones.indexOf(effectorBone);
        const rootIndex = skeleton.bones.indexOf(rootBone);

        if (effectorIndex === -1 || rootIndex === -1) {
            this.ui.showError("Could not find selected bones in the skeleton.");
            return;
        }

        const links = [];
        let currentBone = effectorBone;
        let isDescendant = false;
        while (currentBone) {
            if (currentBone === rootBone) {
                isDescendant = true;
            }
            if (currentBone.parent && skeleton.bones.includes(currentBone.parent)) {
                 links.unshift({ index: skeleton.bones.indexOf(currentBone) });
            } else {
                 links.unshift({ index: skeleton.bones.indexOf(currentBone) });
                 break;
            }

            if(currentBone === rootBone) break;

            currentBone = currentBone.parent;
        }

        if (!isDescendant) {
            this.ui.showError("Invalid IK chain: The end joint is not a descendant of the root joint.");
            return;
        }

        // 1. Create a new Bone for the target
        const targetBone = new THREE.Bone();
        targetBone.name = `IK_Target_${effectorBone.name}`;
        effectorBone.getWorldPosition(targetBone.position);
        
        // Add it to the skeleton's bone list and to the scene graph
        skeleton.bones.push(targetBone);
        this.skinnedMesh.add(targetBone); // Add to skinned mesh to be part of its world matrix

        const targetIndex = skeleton.bones.length - 1;

        // Add a corresponding inverse bind matrix for the new bone
        const inverseMatrix = new THREE.Matrix4();
        targetBone.updateWorldMatrix(true, false);
        inverseMatrix.copy(targetBone.matrixWorld).invert();
        skeleton.boneInverses.push(inverseMatrix);

        // 2. Create the visible target helper (sphere)
        const geometry = new THREE.SphereGeometry(3, 32, 16);
        const material = new THREE.MeshBasicMaterial({ color: 0xff0000, wireframe: true, depthTest: false, depthWrite: false });
        const targetHelper = new THREE.Mesh(geometry, material);
        targetHelper.position.copy(targetBone.position);
        this.scene.add(targetHelper);

        // 3. Create IK data for the solver
        const ikData = {
            target: targetIndex,
            effector: effectorIndex,
            links: links,
            iteration: 40,
        };
        this.solver.iks.push(ikData);

        // 4. Store all relevant objects for management
        const chainInfo = {
            ikData: ikData,
            targetHelper: targetHelper,
            targetBone: targetBone,
            effectorBone: effectorBone,
            rootBone: rootBone
        };

        this.chains.push(chainInfo);
        this.ui.updateIKChainList(this.chains);
    }

    removeChain(index) {
        if (index < 0 || index >= this.chains.length) return;

        const chainToRemove = this.chains[index];
        const skeleton = this.skinnedMesh.skeleton;

        // 1. Detach controls
        if (this.targetControls.object === chainToRemove.targetHelper) {
            this.deselectTarget();
        }

        // 2. Remove target helper from scene
        this.scene.remove(chainToRemove.targetHelper);

        // 3. Remove target bone from skeleton and scene graph
        const boneIndex = skeleton.bones.indexOf(chainToRemove.targetBone);
        if (boneIndex > -1) {
            skeleton.bones.splice(boneIndex, 1);
            skeleton.boneInverses.splice(boneIndex, 1); // Also remove its inverse matrix
        }
        this.skinnedMesh.remove(chainToRemove.targetBone);


        // 4. Remove from solver
        const solverIndex = this.solver.iks.indexOf(chainToRemove.ikData);
        if (solverIndex > -1) {
            this.solver.iks.splice(solverIndex, 1);
        }
        
        // 5. Update indices in other chains if they were affected
        this.solver.iks.forEach(ik => {
            if (ik.target > boneIndex) ik.target--;
            if (ik.effector > boneIndex) ik.effector--;
            ik.links.forEach(link => {
                if (link.index > boneIndex) link.index--;
            });
        });

        // 6. Remove from our list
        this.chains.splice(index, 1);

        // 7. Update UI
        this.ui.updateIKChainList(this.chains);
    }

    // --- Target & Controls Management ---

    selectTarget(targetHelper) {
        this.cancelCreation();
        this.targetControls.attach(targetHelper);
        this.chains.forEach(c => {
            c.targetHelper.material.color.set(c.targetHelper === targetHelper ? 0x00ff00 : 0xff0000);
        });
    }

    deselectTarget() {
        if (this.targetControls.object) {
            this.targetControls.detach();
        }
        this.chains.forEach(c => c.targetHelper.material.color.set(0xff0000));
    }

    enableTargets() {
        this.chains.forEach(chain => (chain.targetHelper.visible = true));
    }

    disableTargets() {
        this.deselectTarget();
        this.chains.forEach(chain => (chain.targetHelper.visible = false));
    }

    // --- Main Update Loop ---

    update() {
        if (!this.enabled || this.chains.length === 0) {
            return;
        }

        // Sync target bones with target helpers
        this.chains.forEach(chain => {
            // Transform helper position to local space of the skinned mesh
            const localPosition = this.skinnedMesh.worldToLocal(chain.targetHelper.position.clone());
            chain.targetBone.position.copy(localPosition);
        });

        // Update the IK solver
        this.solver.update();
    }
}