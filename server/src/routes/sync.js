import express from 'express'
import { one, query } from '../db.js'
import { authRequired } from '../auth.js'

export const syncRouter = express.Router()

// 同步包比普通接口大：单独放宽到 512KB，服务端再限制到 400KB
syncRouter.use(express.json({ limit: '512kb' }))

const MAX_BYTES = 400 * 1024

syncRouter.get('/', authRequired, async (req, res, next) => {
  try {
    const row = await one('SELECT data, updated_at FROM user_state WHERE user_id = $1', [req.user.id])
    res.json({ ok: true, data: row?.data || null, updatedAt: row?.updated_at || null })
  } catch (error) {
    next(error)
  }
})

syncRouter.put('/', authRequired, async (req, res, next) => {
  try {
    const data = req.body?.data
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return res.status(400).json({ ok: false, error: '同步内容无效' })
    }
    const text = JSON.stringify(data)
    const size = Buffer.byteLength(text, 'utf8')
    if (size > MAX_BYTES) {
      return res.status(413).json({ ok: false, error: `同步内容过大（${Math.round(size / 1024)}KB）` })
    }
    await query(
      `INSERT INTO user_state (user_id, data, updated_at) VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()`,
      [req.user.id, text],
    )
    res.json({ ok: true, bytes: size, updatedAt: new Date().toISOString() })
  } catch (error) {
    next(error)
  }
})

// 注销账号 / 主动清空云端数据
syncRouter.delete('/', authRequired, async (req, res, next) => {
  try {
    await query('DELETE FROM user_state WHERE user_id = $1', [req.user.id])
    res.json({ ok: true })
  } catch (error) {
    next(error)
  }
})
