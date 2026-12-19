// Plugin shop: the plugin-marketplace operations of the upstream harness ported to AGH.
// Upstream is a browser shop page plus a host-half RPC service that drives the harness's own
// plugin manager and CLI. AGH has no second browser runtime or in-process plugin-manager RPC,
// so the durable, host-independent capability is the plugin lifecycle itself: search the public
// catalogue, list what is installed, read provenance, install, enable and reload. Every
// operation goes through the documented `agh plugins` CLI, and every failure is returned as
// readable text with isError instead of being thrown.

import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'

const Kind = Symbol.for('TypeBox.Kind')
const str = (options = {}) => ({ [Kind]: 'String', type: 'string', ...options })
const num = (options = {}) => ({ [Kind]: 'Number', type: 'number', ...options })
const obj = (properties, required = []) => ({
  [Kind]: 'Object',
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

const CATALOG_URL = 'https://registry.npmjs.org/-/v1/search'
const CATALOG_KEYWORDS = ['agh-plugin', 'agnes-plugin']
const DEFAULT_SIZE = 20
const MAX_SIZE = 50
const CLI_TIMEOUT_MS = 180_000

function text(value) {
  return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] }
}

function failure(message) {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function errorDetail(error) {
  const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
  const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : ''
  const message = error instanceof Error ? error.message : String(error)
  return [stderr || stdout || message, error?.code !== undefined ? `(exit ${error.code})` : '']
    .filter(Boolean)
    .join(' ')
}

/** The CLI binary: AGH_BIN when set, otherwise the `agh` on PATH. */
function aghBin() {
  const configured = process.env.AGH_BIN
  return typeof configured === 'string' && configured.trim() !== '' ? configured.trim() : 'agh'
}

/** Child environment with every GitHub and model credential removed; plugin operations never
 * need them, so they never reach a spawned process. */
function childEnv() {
  const env = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue
    if (/(TOKEN|API_KEY|SECRET|CREDENTIAL|PASSWORD)/i.test(key)) continue
    env[key] = value
  }
  return env
}

function runAgh(args) {
  return new Promise((resolve) => {
    execFile(
      aghBin(),
      args,
      { env: childEnv(), timeout: CLI_TIMEOUT_MS, maxBuffer: 18 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const tail = [String(stderr || '').trim(), String(stdout || '').trim()].filter(Boolean).join('\n')
          resolve({ ok: false, text: tail || `agh ${args.join(' ')} 失败：${error.message}` })
          return
        }
        const out = String(stdout || '').trim()
        resolve({ ok: true, text: out === '' ? `agh ${args.join(' ')} 已完成（无输出）。` : out })
      },
    )
  })
}

function normalizeEntries(payload, query, size) {
  const objects = Array.isArray(payload?.objects) ? payload.objects : []
  const entries = []
  for (const item of objects) {
    const pkg = item?.package
    if (!pkg || typeof pkg.name !== 'string') continue
    entries.push({
      name: pkg.name,
      version: typeof pkg.version === 'string' ? pkg.version : null,
      description: typeof pkg.description === 'string' ? pkg.description : '',
      keywords: Array.isArray(pkg.keywords) ? pkg.keywords : [],
      license: typeof pkg.license === 'string' ? pkg.license : null,
      updated: typeof pkg.date === 'string' ? pkg.date : null,
      homepage: typeof pkg.links?.homepage === 'string' ? pkg.links.homepage : null,
      repository: typeof pkg.links?.repository === 'string' ? pkg.links.repository : null,
    })
  }
  return { query, size, total: Number(payload?.total) || entries.length, entries }
}

async function searchCatalog({ query = '', size = DEFAULT_SIZE } = {}) {
  const limit = Math.min(Math.max(Number.parseInt(String(size), 10) || DEFAULT_SIZE, 1), MAX_SIZE)
  const terms = CATALOG_KEYWORDS.map((keyword) => `keywords:${keyword}`)
  if (typeof query === 'string' && query.trim() !== '') terms.push(query.trim())
  const url = `${CATALOG_URL}?text=${encodeURIComponent(terms.join(' '))}&size=${limit}`
  let response
  try {
    response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000) })
  } catch (error) {
    throw new Error(
      `无法读取插件目录（${CATALOG_URL}）：${error instanceof Error ? error.message : String(error)}。` +
        '请检查网络或代理设置后重试；本工具不会因为目录不可达而修改任何已安装插件。',
    )
  }
  if (!response.ok) {
    throw new Error(`插件目录返回 HTTP ${response.status}。请稍后重试，或用 query 缩小检索范围。`)
  }
  let payload
  try {
    payload = await response.json()
  } catch (error) {
    throw new Error(`插件目录响应不是有效 JSON：${error instanceof Error ? error.message : String(error)}`)
  }
  return normalizeEntries(payload, typeof query === 'string' ? query : '', limit)
}

function formatCatalog(result) {
  const lines = [`目录检索：${result.query || '(全部)'} · 找到 ${result.total} 个候选，展示前 ${result.entries.length} 个`]
  if (result.entries.length === 0) {
    lines.push('没有匹配的插件。换一个 query，或确认该包已经用 agh-plugin / agnes-plugin 关键字发布。')
    return lines.join('\n')
  }
  for (const entry of result.entries) {
    const meta = [entry.version && `v${entry.version}`, entry.license, entry.updated].filter(Boolean).join(' · ')
    lines.push('', `- ${entry.name}${meta ? ` (${meta})` : ''}`)
    if (entry.description) lines.push(`  ${entry.description}`)
    const link = entry.homepage || entry.repository
    if (link) lines.push(`  ${link}`)
  }
  lines.push('', '安装：plugin_shop_install，参数 spec 填 "<包名>@<版本>"。')
  return lines.join('\n')
}

/** @param {import('@agnes/plugin-api').PluginContext} ctx */
export function main(ctx, config = {}) {
  const tools = ctx.tools

  tools.register({
    name: 'plugin_shop_catalog',
    description:
      '检索 AGH 插件目录（公共 npm registry 上以 agh-plugin / agnes-plugin 为关键字的包）。只读，不改变任何安装状态。',
    parameters: obj({
      query: str({ description: '可选检索词，与插件关键字一起使用；留空列出全部候选。' }),
      size: num({ description: '返回条数，1-50，默认 20。' }),
    }, []),
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: true,
    },
    async execute(args) {
      try {
        return text(formatCatalog(await searchCatalog(args ?? {})))
      } catch (error) {
        return failure(error instanceof Error ? error.message : String(error))
      }
    },
  })

  tools.register({
    name: 'plugin_shop_installed',
    description:
      '列出本机已安装的 AGH 插件（agh plugins tree list --json），返回原始 JSON 清单，便于核对版本与启用状态。只读。',
    parameters: obj({}, []),
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    async execute() {
      const tree = await runAgh(['plugins', 'tree', 'list', '--json'])
      if (tree.ok) return text(tree.text)
      const generations = await runAgh(['plugins', 'generations', '--json'])
      if (generations.ok) return text(generations.text)
      return failure(`无法读取已安装插件清单。\nagh plugins tree list: ${tree.text}\nagh plugins generations: ${generations.text}`)
    },
  })

  tools.register({
    name: 'plugin_shop_provenance',
    description:
      '读取一个已安装插件的来源与审查信息（agh plugins provenance <id> --json），用于安装前/升级前核对来源。只读。',
    parameters: obj({
      id: str({ description: '插件 id（包名或已安装生成的 id）。' }),
    }, ['id']),
    meta: {
      isReadOnly: true,
      isDestructive: false,
      isConcurrencySafe: true,
      isOpenWorld: false,
    },
    async execute(args) {
      const id = typeof args?.id === 'string' ? args.id.trim() : ''
      if (id === '') return failure('id 不能为空。先用 plugin_shop_installed 查看已安装插件。')
      const result = await runAgh(['plugins', 'provenance', id, '--json'])
      return result.ok ? text(result.text) : failure(result.text)
    },
  })

  tools.register({
    name: 'plugin_shop_install',
    description:
      '安装一个 AGH 插件（agh plugins add <spec> --yes）。会下载并写入插件目录、执行审查安装流程，属于有外部副作用的写操作。',
    parameters: obj({
      spec: str({ description: '安装目标，推荐钉版本："<包名>@<版本>"、本地目录或打包的 .tgz 路径。' }),
    }, ['spec']),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: true,
    },
    async execute(args) {
      const spec = typeof args?.spec === 'string' ? args.spec.trim() : ''
      if (spec === '') return failure('spec 不能为空。建议先 plugin_shop_catalog 查包名与版本。')
      const result = await runAgh(['plugins', 'add', spec, '--yes'])
      return result.ok ? text(`已提交安装：${spec}\n\n${result.text}`) : failure(`安装 ${spec} 失败：\n${result.text}`)
    },
  })

  tools.register({
    name: 'plugin_shop_enable',
    description:
      '信任并启用一个已安装的 AGH 插件（agh plugins enable <id> --yes）。会改变宿主加载的插件集合。',
    parameters: obj({
      id: str({ description: '已安装插件 id。' }),
      reload: str({ description: '启用后是否顺带 reload：填 "after" 则额外执行 agh plugins reload。' }),
    }, ['id']),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
    },
    async execute(args) {
      const id = typeof args?.id === 'string' ? args.id.trim() : ''
      if (id === '') return failure('id 不能为空。先用 plugin_shop_installed 查看已安装插件。')
      const enable = await runAgh(['plugins', 'enable', id, '--yes'])
      if (!enable.ok) return failure(`启用 ${id} 失败：\n${enable.text}`)
      const lines = [`已启用 ${id}`, enable.text]
      if (String(args?.reload ?? '').trim().toLowerCase() === 'after') {
        const reload = await runAgh(['plugins', 'reload'])
        lines.push(reload.ok ? `已重载：\n${reload.text}` : `启用已生效，但重载失败：\n${reload.text}`)
      }
      return text(lines.join('\n\n'))
    },
  })

  tools.register({
    name: 'plugin_shop_reload',
    description: '重载插件运行时（agh plugins reload [id]），让已安装或已启用的插件在宿主内生效。写操作，不改插件文件。',
    parameters: obj({
      id: str({ description: '可选：只重载某个插件 id；留空重载全部。' }),
    }, []),
    meta: {
      isReadOnly: false,
      isDestructive: false,
      isConcurrencySafe: false,
      isOpenWorld: false,
    },
    async execute(args) {
      const id = typeof args?.id === 'string' ? args.id.trim() : ''
      const result = id === ''
        ? await runAgh(['plugins', 'reload'])
        : await runAgh(['plugins', 'reload', id])
      return result.ok ? text(result.text) : failure(result.text)
    },
  })

  ctx.skills.register({
    name: 'plugin-shop',
    description: 'How to search, install, enable and reload AGH plugins safely through the plugin shop tools.',
    body: readFileSync(new URL('./skills/plugin-shop/SKILL.md', import.meta.url), 'utf8'),
  })
}

export default main
