import http from 'node:http'
import nodemailer from 'nodemailer'

const PORT = Number(process.env.PORT || 8787)
const ALLOWED = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const MAX_BODY = 100_000

function corsHeaders(allowOrigin) {
  const h = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  }
  if (allowOrigin) {
    h['Access-Control-Allow-Origin'] = allowOrigin
    h.Vary = 'Origin'
  }
  return h
}

function pickAllowOrigin(origin, referer) {
  if (ALLOWED.includes(origin)) return origin
  if (!origin && referer) {
    try {
      const o = new URL(referer).origin
      if (ALLOWED.includes(o)) return o
    } catch {
      return ''
    }
  }
  return ''
}

const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === '1' || process.env.SMTP_SECURE === 'true',
  auth:
    process.env.SMTP_USER != null && process.env.SMTP_USER !== ''
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
      : undefined,
})

const MAIL_TO = process.env.MAIL_TO || 'info@parseconsult.ae'
const MAIL_FROM =
  process.env.MAIL_FROM ||
  (process.env.SMTP_USER ? `"ParseConsult" <${process.env.SMTP_USER}>` : `"ParseConsult" <${MAIL_TO}>`)

async function handlePost(req, res, allowOrigin) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) {
      res.writeHead(413, corsHeaders(allowOrigin)).end()
      return
    }
    chunks.push(chunk)
  }
  let body
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    res.writeHead(400, corsHeaders(allowOrigin)).end()
    return
  }

  if (body.website != null && String(body.website).trim() !== '') {
    res.writeHead(400, corsHeaders(allowOrigin)).end()
    return
  }
  const name = String(body.fullName || '').trim()
  const message = String(body.message || '').trim()
  if (!name) {
    res.writeHead(400, corsHeaders(allowOrigin)).end()
    return
  }

  const subject = String(body.mailSubject || `Site: ${name}`).slice(0, 300)
  const text = String(body.textBody || JSON.stringify(body, null, 2))
  const replyTo = String(body.email || '').trim() || undefined

  try {
    await transport.sendMail({
      from: MAIL_FROM,
      to: MAIL_TO,
      replyTo,
      subject,
      text,
    })
    res.writeHead(204, corsHeaders(allowOrigin)).end()
  } catch (e) {
    console.error(e)
    res.writeHead(502, corsHeaders(allowOrigin)).end()
  }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || ''
  const referer = req.headers.referer || ''
  const allowOrigin = pickAllowOrigin(origin, referer)

  if (req.method === 'OPTIONS') {
    if (!allowOrigin) {
      res.writeHead(403).end()
      return
    }
    res.writeHead(204, corsHeaders(allowOrigin)).end()
    return
  }

  if (req.method !== 'POST') {
    if (allowOrigin) {
      res.writeHead(405, corsHeaders(allowOrigin)).end()
    } else {
      res.writeHead(405).end()
    }
    return
  }

  if (!ALLOWED.length || !process.env.SMTP_HOST) {
    res.writeHead(500).end()
    return
  }

  if (!allowOrigin) {
    res.writeHead(403).end()
    return
  }

  await handlePost(req, res, allowOrigin)
})

server.listen(PORT, '127.0.0.1', () => {
  console.error(`contact-server http://127.0.0.1:${PORT}`)
})
