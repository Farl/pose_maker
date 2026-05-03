import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

export class AssetLoader {
    constructor() {
        this.fbxLoader = new FBXLoader();
    }

    load(source) {
        return new Promise((resolve, reject) => {
            const url = (source instanceof File) ? URL.createObjectURL(source) : source;
            
            this.fbxLoader.load(
                url,
                (object) => {
                    if (source instanceof File) {
                        URL.revokeObjectURL(url);
                    }
                    resolve(object);
                },
                undefined, // onProgress callback can be implemented here
                (error) => {
                    if (source instanceof File) {
                        URL.revokeObjectURL(url);
                    }
                    console.error('An error happened during loading:', error);
                    reject(error);
                }
            );
        });
    }
}