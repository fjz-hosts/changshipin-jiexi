// 可靠删除：删掉要真删掉，删不掉要老实说
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { deleteFile } = require('../src/deleter')
const { removeFileInRoot } = require('../src/downloadfiles')

function tempDir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `csp-del-${tag}-`))
  return dir
}

test('deleter：普通文件能删掉，并说明用的哪种办法', () => {
  const dir = tempDir('plain')
  const file = path.join(dir, 'a.txt')
  fs.writeFileSync(file, 'x')
  const result = deleteFile(file)
  assert.equal(result.ok, true)
  assert.equal(result.missing, false)
  assert.equal(fs.existsSync(file), false)
  assert.match(String(result.method), /node|cmd|powershell/)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('deleter：文件本来就不在时算成功，标记 missing', () => {
  const dir = tempDir('gone')
  const result = deleteFile(path.join(dir, 'nope.txt'))
  assert.equal(result.ok, true)
  assert.equal(result.missing, true)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('deleter：空路径直接失败，不抛异常', () => {
  assert.equal(deleteFile('').ok, false)
  assert.equal(deleteFile('').missing, true)
})

test('下载记录：删文件后连空的剧名文件夹一起清掉', () => {
  const root = tempDir('root')
  const showDir = path.join(root, '剧名')
  fs.mkdirSync(showDir)
  const file = path.join(showDir, '第1集.mp4')
  fs.writeFileSync(file, 'x')
  const result = removeFileInRoot(file, root)
  assert.equal(result.removed, true)
  assert.equal(fs.existsSync(file), false)
  assert.equal(fs.existsSync(showDir), false)
  fs.rmSync(root, { recursive: true, force: true })
})

test('下载记录：文件已不存在时返回 missing 而不是报错', () => {
  const root = tempDir('root2')
  const result = removeFileInRoot(path.join(root, '没了.mp4'), root)
  assert.equal(result.removed, false)
  assert.equal(result.missing, true)
  fs.rmSync(root, { recursive: true, force: true })
})

test('下载记录：删除目录外的文件会被拒绝', () => {
  const root = tempDir('root3')
  const outside = tempDir('outside')
  const decoy = path.join(outside, 'keep.txt')
  fs.writeFileSync(decoy, 'x')
  const result = removeFileInRoot(decoy, root)
  assert.equal(result.removed, false)
  assert.ok(result.error)
  assert.equal(fs.existsSync(decoy), true)
  fs.rmSync(root, { recursive: true, force: true })
  fs.rmSync(outside, { recursive: true, force: true })
})
