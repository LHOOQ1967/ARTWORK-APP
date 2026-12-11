import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return sourceFiles(file)
    return file.endsWith('.tsx') ? [file] : []
  })
}

describe('application action buttons', () => {
  it('uses the shared treatment on visible Save and Delete actions', () => {
    const problems: string[] = []
    for (const file of [...sourceFiles('app'), ...sourceFiles('components')]) {
      const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      function visit(node: ts.Node) {
        if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === 'button') {
          const attrs = node.openingElement.attributes.properties.filter(ts.isJsxAttribute)
          const names = attrs.filter((attr) => ['title', 'aria-label'].includes(attr.name.getText(source)))
            .map((attr) => attr.getText(source)).join(' ')
          const content = node.children.map((child) => child.getText(source)).join('')
          const label = `${names} ${content}`
          const deleting = /\b(delete|deleting|remove|supprimer)\b|🗑|\[delete\]/i.test(label)
          const saving = /\b(save|enregistrer)\b/i.test(label)
          if (deleting || saving) {
            const action = deleting ? 'action-delete' : 'action-save'
            const className = attrs.find((attr) => attr.name.getText(source) === 'className')
            const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
            if (!className?.getText(source).includes(action)) problems.push(`${file}:${line} missing ${action}`)
            if (content.trim() === '' && !names) problems.push(`${file}:${line} missing an accessible name`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(source)
    }
    expect(problems).toEqual([])
  })
})
