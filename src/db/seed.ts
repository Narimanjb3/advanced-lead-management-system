import "dotenv/config";
import { initializeDemo } from "./demo";
import { pool } from "./index";

initializeDemo().then(() => {
  console.log("Demo workspace ready. Existing data was preserved.");
}).catch((err) => {
  console.error("Could not initialize the demo workspace:", err);
  process.exitCode = 1;
}).finally(() => pool.end());
