require("dotenv").config();

const { loadSecretsFromParameterStore } = require("./config/secrets");

const PORT = process.env.PORT || 5000;

let server;
let disconnectDB;
let isShuttingDown = false;

async function startServer() {
  try {
    await loadSecretsFromParameterStore();

    // Loaded only now, because the database client reads DATABASE_URL when
    // it is first required.
    const db = require("./config/db");
    const app = require("./app");
    disconnectDB = db.disconnectDB;

    await db.connectDB();

    server = app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  console.log(`${signal} received. Shutting down gracefully...`);

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    if (disconnectDB) await disconnectDB();
  } catch (error) {
    console.error("Error during shutdown:", error);
    exitCode = 1;
  } finally {
    process.exit(exitCode);
  }
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

process.once("unhandledRejection", (error) => {
  console.error("Unhandled rejection:", error);
  shutdown("Unhandled rejection", 1);
});

startServer();
