import "../src/env";
import { storePhotos } from "../src/lib/media/person-photos";

// The daily photo job by hand: npx tsx scripts/store-photos.ts (in the container on the VM, so MEDIA_DIR is the volume).
storePhotos().then((r) => { console.log(r); process.exit(0); }, (e) => { console.error(e); process.exit(1); });
