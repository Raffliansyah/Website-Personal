import { createServerRuntime } from '../server/http/server-runtime.ts'

export default createServerRuntime(process.env, record => console.info(JSON.stringify(record))).handle
