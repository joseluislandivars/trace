import { unlinkSync } from "node:fs";
import { connect, createServer } from "node:net";

const OPEN_MESSAGE = "This folder is already open. Check the other terminal window.";

function listen(lock, socket) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      lock.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      lock.off("error", onError);
      resolve();
    };
    lock.once("error", onError);
    lock.once("listening", onListening);
    lock.listen(socket);
  });
}

function probe(socket) {
  return new Promise((resolve) => {
    const client = connect(socket);
    client.once("connect", () => {
      client.end();
      resolve({ live: true });
    });
    client.once("error", (error) => {
      resolve({ live: false, code: error.code });
    });
  });
}

function alreadyOpen() {
  return new Error(OPEN_MESSAGE);
}

/** Take the folder lock. On Unix, recover a leftover socket from a killed run. */
export async function acquireFolderLock(socket, windows = process.platform === "win32") {
  const lock = createServer();
  try {
    await listen(lock, socket);
    lock.unref();
    return lock;
  } catch (error) {
    lock.close();
    if (windows || error.code !== "EADDRINUSE") throw alreadyOpen();
  }

  const result = await probe(socket);
  if (result.live || (result.code !== "ECONNREFUSED" && result.code !== "ENOENT")) {
    throw alreadyOpen();
  }
  try {
    unlinkSync(socket);
  } catch (error) {
    if (error.code !== "ENOENT") throw alreadyOpen();
  }

  const retry = createServer();
  try {
    await listen(retry, socket);
    retry.unref();
    return retry;
  } catch {
    retry.close();
    throw alreadyOpen();
  }
}
