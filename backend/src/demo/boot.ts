import type { RequestListener } from 'node:http'
import { connect } from 'node:net'
import mongoose from 'mongoose'
import { connectDatabase } from '@/config/database.ts'
import { logger } from '@/utils/logger.ts'
import { seedDefaultRoles } from '@/utils/seedRoles.ts'
import { seedOrganizations } from '@/utils/seedOrganizations.ts'
import { answerForPartners, demoReady } from './child.ts'

/** The demo's start, in place of index.ts bootstrap(): today's made-up data and the app — none of the timed jobs. */
export async function bootDemo(app: RequestListener): Promise<void> {
  // A refused call out nobody waited for must not end the demo.
  process.on('unhandledRejection', reason => logger.debug({ reason }, 'demo'))
  const { hostname, port } = new URL(process.env['DATABASE_URL']!)
  // Its database program is started once this process has the port, and may first have to be fetched.
  for (let i = 0; i < 1200 && !(await up(hostname, Number(port))); i++) await new Promise(r => setTimeout(r, 200))
  await connectDatabase()
  await seedDefaultRoles()
  await seedOrganizations()
  await Promise.all(Object.values(mongoose.models).map(m => m.init().catch(() => undefined)))
  await (await import('./seed.ts')).seedDemo()
  answerForPartners((await import('./partners.ts')).partners)
  demoReady(app)
}

const up = (host: string, port: number) => new Promise<boolean>(resolve => {
  const s = connect({ host, port })
  s.once('connect', () => { s.destroy(); resolve(true) })
  s.once('error', () => { s.destroy(); resolve(false) })
})
