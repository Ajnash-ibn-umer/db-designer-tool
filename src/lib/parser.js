/**
 * DSL Parser for DB Diagram syntax
 *
 * Supported syntax:
 *   Table tablename {
 *     fieldname: type [attr1, attr2, ref> other_table.field]
 *   }
 *
 * Supported field attributes:
 *   pk, unique, not null, null, increment, auto_increment
 *   ref> table.field  (many-to-one)
 *   ref< table.field  (one-to-many)
 *   ref<> table.field (many-to-many)
 *   rel> table.field  (alias for ref>)
 */

/**
 * @typedef {Object} FieldDef
 * @property {string} name
 * @property {string} type
 * @property {boolean} pk
 * @property {boolean} unique
 * @property {boolean} notNull
 * @property {boolean} increment
 * @property {string|null} refTarget  - "tableName.fieldName"
 * @property {string|null} refType    - ">" | "<" | "<>"
 */

/**
 * @typedef {Object} TableDef
 * @property {string} name
 * @property {FieldDef[]} fields
 */

/**
 * @typedef {Object} Relationship
 * @property {string} fromTable
 * @property {string} fromField
 * @property {string} toTable
 * @property {string} toField
 * @property {string} type  - ">" | "<" | "<>"
 */

/**
 * @typedef {Object} ParseResult
 * @property {TableDef[]} tables
 * @property {Relationship[]} relationships
 * @property {string[]} errors
 */

/**
 * Parses field attribute bracket content like "[pk, unique, ref> orders.user_id]"
 * @param {string} attrStr
 * @returns {Partial<FieldDef>}
 */
function parseAttributes(attrStr) {
    const attrs = {
        pk: false,
        unique: false,
        notNull: false,
        increment: false,
        refTarget: null,
        refType: null,
    }

    // Extract ref / rel directives first
    const refMatch = attrStr.match(/\b(ref|rel)\s*(<>|>|<)\s*([\w]+)\.([\w]+)/i)
    if (refMatch) {
        attrs.refType = refMatch[2]
        attrs.refTarget = `${refMatch[3]}.${refMatch[4]}`
    }

    const lower = attrStr.toLowerCase()
    if (/\bpk\b/.test(lower)) attrs.pk = true
    if (/\bunique\b/.test(lower)) attrs.unique = true
    if (/\bnot\s+null\b/.test(lower)) attrs.notNull = true
    if (/\b(increment|auto_increment)\b/.test(lower)) attrs.increment = true

    return attrs
}

/**
 * Parses a single field line: "fieldname: type [attrs]"
 * @param {string} line
 * @returns {FieldDef|null}
 */
function parseField(line) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) return null

    // Match: name: type [optional attrs]
    const fieldRegex = /^([\w]+)\s*:\s*([\w\s]+?)(?:\s*\[([^\]]*)\])?\s*$/
    const match = trimmed.match(fieldRegex)
    if (!match) return null

    const [, name, type, attrStr = ''] = match
    const attrs = parseAttributes(attrStr)

    return {
        name: name.trim(),
        type: type.trim(),
        ...attrs,
    }
}

/**
 * Main parse function — converts DSL text into a structured schema + relationships.
 * Gracefully recovers from errors.
 *
 * @param {string} text
 * @returns {ParseResult}
 */
export function parse(text) {
    console.log({ text })
    /** @type {TableDef[]} */
    const tables = []
    /** @type {Relationship[]} */
    const relationships = []
    /** @type {string[]} */
    const errors = []

    const lines = text.split('\n')
    let i = 0

    while (i < lines.length) {
        const line = lines[i].trim()

        // Match: Table tableName {
        const tableMatch = line.match(/^[Tt]able\s+([\w]+)\s*\{?\s*$/)
        if (tableMatch) {
            const tableName = tableMatch[1]
            const fields = []

            // Check if opening brace is on same line or next
            let started = line.includes('{')
            i++

            if (!started) {
                // Look for opening brace on next line
                while (i < lines.length && !lines[i].includes('{')) i++
                i++
            }

            // Parse fields until closing brace
            while (i < lines.length) {
                const fieldLine = lines[i].trim()
                if (fieldLine === '}') {
                    i++
                    break
                }

                const field = parseField(fieldLine)
                if (field) {
                    fields.push(field)

                    // Register relationship
                    if (field.refTarget && field.refType) {
                        const [toTable, toField] = field.refTarget.split('.')
                        relationships.push({
                            fromTable: tableName,
                            fromField: field.name,
                            toTable,
                            toField,
                            type: field.refType,
                        })
                    }
                } else if (fieldLine && !fieldLine.startsWith('//') && !fieldLine.startsWith('#')) {
                    errors.push(`Line ${i + 1}: Could not parse field: "${fieldLine}"`)
                }
                i++
            }

            tables.push({ name: tableName, fields })
        } else {
            i++
        }
    }

    return { tables, relationships, errors }
}
