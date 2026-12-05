/**
 * The upstream entry used to build `vendor/razzia/server.mjs`.
 *
 * It is `packages/socket/src/index.ts` without the `listen()`: the Dopame host
 * server (`server.ts` at the project root) owns the single HTTP server and hands
 * the upgrade to `createSocketServer`. Kept here so the bundle can be rebuilt
 * without reconstructing it by hand; see `vendor/razzia/README.md`.
 */
export { app, createSocketServer } from "@razzia/socket/app"
export { initConfig, getPath } from "@razzia/socket/services/config"
export { default as Registry } from "@razzia/socket/services/registry"
export { getIo, setIo } from "@razzia/socket/services/io"
