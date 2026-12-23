/**
 * The known system variables of the Arx engine.
 *
 * @remarks
 * The names and the descriptions follow the Script Variables page of the Arx Libertatis Wiki. The types are the
 * script types: the entity and spell IDs are text, and a numeric variable is either an int or a number.
 */
export type SystemVariableType = 'int' | 'number' | 'string'

/**
 * What a system variable is and what it returns.
 */
export type SystemVariableInfo = {
  /**
   * The type of the value the engine writes into a variable of this sign.
   */
  readonly type: SystemVariableType
  /**
   * What the engine reads the variable for.
   */
  readonly description: string
}

/**
 * The type of the value a parameter system variable returns, by its sign.
 */
const PARAMETER_TYPES: Readonly<Record<string, SystemVariableType | undefined>> = {
  '#': 'int',
  '&': 'number',
  $: 'string',
}

/**
 * The system variables whose name is the whole name.
 */
const SYSTEM_VARIABLES: ReadonlyMap<string, SystemVariableInfo> = new Map([
  [
    '#timer1',
    {
      type: 'int',
      description:
        'Elapsed time in milliseconds since the last starttimer timer1 call (or 0 if the stopwatch is stopped).',
    },
  ],
  [
    '#timer2',
    {
      type: 'int',
      description:
        'Elapsed time in milliseconds since the last starttimer timer2 call (or 0 if the stopwatch is stopped).',
    },
  ],
  [
    '#timer3',
    {
      type: 'int',
      description:
        'Elapsed time in milliseconds since the last starttimer timer3 call (or 0 if the stopwatch is stopped).',
    },
  ],
  [
    '#timer4',
    {
      type: 'int',
      description:
        'Elapsed time in milliseconds since the last starttimer timer4 call (or 0 if the stopwatch is stopped).',
    },
  ],
  ['$objontop', { type: 'string', description: 'ID of the entity above the caller (or "none").' }],
  ['&playerdist', { type: 'number', description: 'Distance between the caller and the player.' }],
  ['#playerdist', { type: 'int', description: 'Distance between the caller and the player.' }],
  [
    'amount',
    { type: 'number', description: 'Number of items in the stack if the caller is an item (stack), 0 otherwise.' },
  ],
  ['angle', { type: 'number', description: 'Yaw of the caller.' }],
  ['arxdays', { type: 'int', description: 'In-game time since the start of the playthrough, in in-universe days.' }],
  ['arxhours', { type: 'int', description: 'In-game time since the start of the playthrough, in in-universe hours.' }],
  [
    'arxminutes',
    { type: 'int', description: 'In-game time since the start of the playthrough, in in-universe minutes.' },
  ],
  [
    'arxseconds',
    { type: 'int', description: 'In-game time since the start of the playthrough, in in-universe seconds.' },
  ],
  [
    'arxtime_hours',
    { type: 'int', description: 'Time of the day, in in-universe hours (1-12, 0 at the start of the game).' },
  ],
  [
    'arxtime_minutes',
    { type: 'int', description: 'Time of the day, in in-universe minutes (1-60, 0 at the start of the game).' },
  ],
  [
    'arxtime_seconds',
    { type: 'int', description: 'Time of the day, in in-universe seconds (1-60, 0 at the start of the game).' },
  ],
  ['behavior', { type: 'string', description: 'Current behavior of the caller NPC.' }],
  ['camera', { type: 'string', description: 'ID of the active camera, or "none".' }],
  ['caster', { type: 'string', description: 'Caster of the caller, or none if the caller is not a summoned entity.' }],
  ['class', { type: 'string', description: 'Class name of the caller.' }],
  ['demo', { type: 'int', description: '1 if the demo data is in use.' }],
  ['dragged', { type: 'string', description: 'ID of the item being dragged by the player, or "none".' }],
  ['durability', { type: 'number', description: 'Current durability value of the caller.' }],
  ['fighting', { type: 'int', description: '1 if the player is in combat mode, 0 otherwise.' }],
  ['focal', { type: 'number', description: 'Focal value of the current camera.' }],
  [
    'gamedays',
    {
      type: 'int',
      description: 'In-game time since the start of the playthrough, in days (in 10-days before Arx Libertatis 1.2).',
    },
  ],
  ['gamehours', { type: 'int', description: 'In-game time since the start of the playthrough, in hours.' }],
  ['gameminutes', { type: 'int', description: 'In-game time since the start of the playthrough, in minutes.' }],
  ['gameseconds', { type: 'int', description: 'In-game time since the start of the playthrough, in seconds.' }],
  [
    'gore',
    {
      type: 'int',
      description: '0 for low-violence versions, 1 for normal versions (Arx Libertatis always reports 1).',
    },
  ],
  ['hover', { type: 'string', description: 'Entity under the mouse cursor or crosshair.' }],
  ['ininitpos', { type: 'int', description: '1 if the caller is exactly at its initial position, 0 otherwise.' }],
  ['inplayerinventory', { type: 'int', description: '1 if the caller is in the player inventory, 0 otherwise.' }],
  ['last_spawned', { type: 'string', description: 'ID of the last entity spawned by a script.' }],
  ['life', { type: 'number', description: 'Current health value of the caller NPC.' }],
  ['mana', { type: 'number', description: 'Current mana value of the caller NPC.' }],
  ['maxdurability', { type: 'number', description: 'Maximum durability value of the caller.' }],
  ['maxlife', { type: 'number', description: 'Maximum health value of the caller NPC.' }],
  ['maxmana', { type: 'number', description: 'Maximum mana value of the caller NPC.' }],
  ['me', { type: 'string', description: 'ID of the caller.' }],
  ['npcinsight', { type: 'string', description: 'ID of the first NPC seen by the caller, or "none".' }],
  ['offscreen', { type: 'int', description: 'Visibility of the caller.' }],
  ['onscreen', { type: 'int', description: 'Visibility of the caller.' }],
  ['player_gold', { type: 'number', description: 'Amount of gold carried by the player.' }],
  ['player_hunger', { type: 'number', description: 'Hunger value of the player.' }],
  ['player_life', { type: 'number', description: 'Current full life of the player.' }],
  ['player_mana', { type: 'number', description: 'Current mana level of the player.' }],
  ['player_maxlife', { type: 'number', description: 'Maximum life of the player.' }],
  ['player_maxmana', { type: 'number', description: 'Maximum mana level of the player.' }],
  ['player_zone', { type: 'string', description: 'ID of the zone the player is in, "none" if in no zone.' }],
  [
    'playercasting',
    {
      type: 'int',
      description: '1 if the player is casting a life_drain, harm, fire/ice_field or (mass_)lightning_strike spell.',
    },
  ],
  ['poisoned', { type: 'number', description: 'The poisoned value of the caller NPC.' }],
  ['price', { type: 'number', description: 'Price in gold of the caller item.' }],
  ['player_poison', { type: 'number', description: 'Poisoned value of the player.' }],
  ['poisonous', { type: 'number', description: 'The poisonous value of the caller item.' }],
  ['scale', { type: 'number', description: 'Scale of the caller, in percent.' }],
  ['sender', { type: 'string', description: 'ID of the entity that sent the current event.' }],
  ['speaking', { type: 'int', description: '1 if the caller is currently speaking, 0 otherwise.' }],
  ['spell', { type: 'string', description: 'Last spell cast by the caller that is still active, or none.' }],
  ['spelllevel', { type: 'number', description: 'Current caster level of the player.' }],
  ['target', { type: 'string', description: 'Current target ID of the caller, or "none".' }],
  ['viewx', { type: 'number', description: 'X component of the 3D view direction vector of the caller.' }],
  ['viewy', { type: 'number', description: 'Y component of the 3D view direction vector of the caller.' }],
  ['viewz', { type: 'number', description: 'Z component of the 3D view direction vector of the caller.' }],
])

/**
 * The system variables whose name carries a suffix.
 */
const SYSTEM_VARIABLE_PREFIXES: ReadonlyArray<readonly [string, SystemVariableInfo]> = [
  ['angle_', { type: 'number', description: 'Yaw of the given entity.' }],
  ['angleto_', { type: 'number', description: 'Direction (yaw) from the caller to the given entity.' }],
  ['anglex_', { type: 'number', description: 'X component of the 2D direction vector of the given entity.' }],
  ['anglez_', { type: 'number', description: 'Z component of the 2D direction vector of the given entity.' }],
  [
    'caster_',
    { type: 'string', description: 'Caster of the given summoned entity or spell, or none if it does not exist.' },
  ],
  ['class_', { type: 'string', description: 'Class name of the given entity, or spell name of the given spell.' }],
  [
    'dist_',
    {
      type: 'number',
      description: 'Distance between the caller and the entity with the given ID, 99999999999.0 on error.',
    },
  ],
  ['inzone_', { type: 'int', description: '1 if the caller is in the area with the given ID, 0 otherwise.' }],
  [
    'myspell_',
    { type: 'int', description: '1 if the caller is casting a spell with the given spell name, 0 otherwise.' },
  ],
  ['offscreen_', { type: 'int', description: 'Visibility of the given entity.' }],
  ['onscreen_', { type: 'int', description: 'Visibility of the given entity.' }],
  ['player_attribute_', { type: 'number', description: 'Player attribute, including modifiers.' }],
  ['player_skill_', { type: 'number', description: 'Player skill, including modifiers.' }],
  [
    'playerspell_',
    {
      type: 'int',
      description:
        '1 if the player is casting a spell with the given spell name (or "invisibility" when invisibility > 0.3).',
    },
  ],
  [
    'possess_',
    {
      type: 'int',
      description: '1 if the given item is in the player inventory, 2 if it is equipped by the player, 0 otherwise.',
    },
  ],
  [
    'realdist_',
    {
      type: 'number',
      description: 'Portal-based walking distance between the caller and the entity with the given ID.',
    },
  ],
  [
    'repairprice_',
    {
      type: 'number',
      description:
        'Cost in gold for the caller to repair the item with the given ID (-1.f if it is not repairable or already fully repaired).',
    },
  ],
  [
    'rnd_',
    {
      type: 'number',
      description:
        '^RND_<amount> generates a random number at runtime between 0 (inclusive) and <amount> (exclusive). When assigned to an integer variable, the generated decimal number is truncated to a whole number. For example, ^RND_2 can generate the integers 0 and 1, and ^RND_10 can generate 0, 1, 2, ..., 8, and 9. ^RND_0 is forbidden: it causes an infinite loop in all Arx Fatalis versions and in Arx Libertatis versions before 1.3.',
    },
  ],
  [
    'rune_',
    {
      type: 'int',
      description: '0 if the player does not have the given rune, and unspecified non-zero value otherwise.',
    },
  ],
  ['spell_', { type: 'string', description: 'Last spell cast by the given entity that is still active, or none.' }],
  [
    'spelllevel_',
    { type: 'number', description: 'The caster level of the given spell or -1 if the spell does not exist.' },
  ],
  ['viewx_', { type: 'number', description: 'X component of the 3D view direction vector of the given entity.' }],
  ['viewy_', { type: 'number', description: 'Y component of the 3D view direction vector of the given entity.' }],
  ['viewz_', { type: 'number', description: 'Z component of the 3D view direction vector of the given entity.' }],
]

/**
 * Reads the ordinal of a parameter number.
 *
 * @param index The number of the parameter, from one.
 *
 * @returns The ordinal, like `1st`.
 */
function ordinalOf(index: number): string {
  const lastTwo = index % 100

  if (lastTwo >= 11 && lastTwo <= 13) {
    return `${index}th`
  }

  const last = index % 10

  if (last === 1) {
    return `${index}st`
  }

  if (last === 2) {
    return `${index}nd`
  }

  if (last === 3) {
    return `${index}rd`
  }

  return `${index}th`
}

/**
 * Reads a parameter system variable.
 *
 * @param name The name of the variable, without the leading `^`.
 *
 * @returns The type and the description, or `undefined` when the name is not a parameter variable.
 */
function parameterVariableOf(name: string): SystemVariableInfo | undefined {
  const sign = name.charAt(0)
  const type = PARAMETER_TYPES[sign]

  if (type === undefined) {
    return undefined
  }

  const rest = name.slice(1)

  if (!rest.startsWith('param')) {
    return undefined
  }

  const number = rest.slice('param'.length)

  if (!/^[1-9]\d*$/u.test(number)) {
    return undefined
  }

  return {
    type,
    description: `${ordinalOf(Number(number))} parameter that the event handler receives.`,
  }
}

/**
 * Reads what a system variable is.
 *
 * @param name The name of the variable, without the leading `^`.
 *
 * @returns The type and the description, or `undefined` when the variable is not known.
 */
export function systemVariableOf(name: string): SystemVariableInfo | undefined {
  const key = name.toLowerCase()
  const parameter = parameterVariableOf(key)

  if (parameter !== undefined) {
    return parameter
  }

  const exact = SYSTEM_VARIABLES.get(key)

  if (exact !== undefined) {
    return exact
  }

  for (const [prefix, info] of SYSTEM_VARIABLE_PREFIXES) {
    if (key.startsWith(prefix)) {
      return info
    }
  }

  return undefined
}

/**
 * Reads the type of a system variable.
 *
 * @remarks
 * A known name has the type of its entry. A name the editor does not know still has the type its sign carries, when
 * the second character is one of the signs of the variables.
 *
 * @param name The name of the variable, without the leading `^`.
 *
 * @returns The type, or `undefined` when neither the name nor its sign carries one.
 */
export function systemVariableTypeOf(name: string): SystemVariableType | undefined {
  const info = systemVariableOf(name)

  if (info !== undefined) {
    return info.type
  }

  const sign = name.charAt(0)

  if (sign === '#') {
    return 'int'
  }

  if (sign === '&') {
    return 'number'
  }

  if (sign === '$') {
    return 'string'
  }

  return undefined
}
