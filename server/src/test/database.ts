import MongoStore from 'connect-mongo';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../config/database.js';

let mongod: MongoMemoryServer | undefined;

// Every app creates the index of its session store in the background. Closing the connection before that
// is done is an unhandled error, which fails the run although every test passed.
const sessionStores: Pick<MongoStore, 'length'>[] = [];
const createStore = MongoStore.create.bind(MongoStore);
MongoStore.create = (options) => {
  const store = createStore(options);
  sessionStores.push(store);
  return store;
};

/** Counting sessions waits for the index first. An error is fine: a test may have closed the database itself. */
async function sessionStoresReady(): Promise<void> {
  const stores = sessionStores.splice(0);
  await Promise.all(
    stores.map((store) => new Promise<void>((resolve) => void store.length(() => resolve()))),
  );
}

export async function startTestDatabase(): Promise<void> {
  mongod = await MongoMemoryServer.create();
  await connectDatabase(mongod.getUri('jobvault-test'));
}

export async function stopTestDatabase(): Promise<void> {
  await sessionStoresReady();
  await disconnectDatabase();
  await mongod?.stop();
  mongod = undefined;
}

export async function clearTestDatabase(): Promise<void> {
  const collections = await mongoose.connection.db?.collections();
  await Promise.all((collections ?? []).map((collection) => collection.deleteMany({})));
}
