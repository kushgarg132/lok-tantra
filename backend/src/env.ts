// Import first (`import "@/env"`): ES imports are hoisted, so env must load in its own module
// before anything that reads process.env at import time. Files are relative to the working
// directory, which npm -w and the Docker image set to backend/: .env.local wins over .env.
import { config } from "dotenv";

config({ path: ".env.local" });
config();
