import type { ArxVector3 } from 'arx-convert/types'
import type { ArxMap } from '../../../../../generator/ArxMap.ts'
import { entityNameOf } from '../../../../../generator/arxMap/entityNames.ts'

/**
 * The pattern of the ascii uppercase letters.
 */
const ASCII_UPPERCASE = /[A-Z]/gu

/**
 * Lowercases the ascii letters only, the way the engine lowercases the script.
 *
 * @param text The text to read.
 *
 * @returns The text with its ascii uppercase letters lowered.
 */
export function asciiLowerCaseOf(text: string): string {
  return text.replaceAll(ASCII_UPPERCASE, (character) => {
    return String.fromCodePoint((character.codePointAt(0) ?? 0) + 32)
  })
}

/**
 * The value of a system variable or of an event parameter, in the type the engine gives it.
 */
export type AppearanceSystemValue =
  | {
      /**
       * A text value.
       */
      readonly type: 'text'
      /**
       * The text.
       */
      readonly value: string
    }
  | {
      /**
       * A numeric value.
       */
      readonly type: 'number'
      /**
       * The number.
       */
      readonly value: number
      /**
       * Whether the engine stores the number as a long.
       *
       * @remarks
       * The long is truncated by the engine; the float is not. The flag only matters when the value is read as text.
       */
      readonly integer?: boolean
    }

/**
 * What the scripts of an entity can read about one entity through the world lookup.
 */
export type AppearanceEntityFacts = {
  /**
   * The position of the entity, in the game's coordinates.
   */
  readonly position?: ArxVector3
  /**
   * The yaw of the entity, in degrees.
   */
  readonly yaw?: number
  /**
   * The groups of the entity, like `undead` or `provisions`.
   */
  readonly groups?: readonly string[]
  /**
   * The object types of the entity, like `weapon` or `ring`.
   *
   * @remarks
   * The names are the ones `SETOBJECTTYPE` takes; the first letter picks the engine type flag.
   */
  readonly types?: readonly string[]
  /**
   * The engine type flags of the entity, when the caller already has the bit mask.
   */
  readonly typeFlags?: number
  /**
   * The current target of the entity: `none`, `player` or an entity id.
   */
  readonly target?: string
}

/**
 * The world an entity's scripts see besides the entity itself.
 *
 * @remarks
 * The first-load events do not need a world: the current entity knows its own groups, type flags and target from its
 * own script, and the sender of the events is `none`, with no parameters. A caller that has more of the level can pass
 * this world to answer what the scripts ask about the other entities, the event sender and the event parameters.
 */
export type AppearanceWorld = {
  /**
   * What the caller knows about the current entity besides the DLF object.
   */
  readonly self?: AppearanceEntityFacts
  /**
   * The sender of the events: `null` or `undefined` is `none`, `player` is the player, anything else is an id.
   */
  readonly sender?: string | null
  /**
   * The parameters of the event: `^$PARAM1`, `^&PARAM2` and `^#PARAM3` read these by their place.
   */
  readonly parameters?: readonly string[]
  /**
   * Looks up another entity by its lower case id, like `marker_0001`.
   *
   * @param id The lower case id of the entity.
   *
   * @returns The facts of the entity, or `undefined` when the world has no such entity.
   */
  readonly entityOf?: (id: string) => AppearanceEntityFacts | undefined
  /**
   * Reads a system variable the appearance does not model itself.
   *
   * @remarks
   * The name is lower case and carries no leading `^`, like `player_attribute_strength`.
   */
  readonly systemVariableOf?: (name: string) => AppearanceSystemValue | undefined
}

/**
 * The engine type flags of the object types, by the first letter of the type name.
 *
 * @remarks
 * This mirrors `ARX_EQUIPMENT_GetObjectTypeFlag` in `src/game/Equipment.cpp`: the engine looks at the first letter of
 * the type word only, so `weapon`, `w` and `wood` all give the weapon flag.
 */
const OBJECT_TYPE_FLAGS: Readonly<Record<string, number>> = {
  a: 1 << 8,
  b: 1 << 4,
  d: 1 << 1,
  h: 1 << 9,
  l: 1 << 11,
  r: 1 << 10,
  s: 1 << 5,
  w: 1 << 0,
  '1': 1 << 2,
  '2': 1 << 3,
}

/**
 * Reads the engine type flag of an object type name.
 *
 * @param type The type name, like `weapon` or `ring`.
 *
 * @returns The flag, or zero when the first letter is not a type of the engine.
 */
export function objectTypeFlagOf(type: string): number {
  return OBJECT_TYPE_FLAGS[type.charAt(0).toLowerCase()] ?? 0
}

/**
 * Reads the type flags of a world entity.
 *
 * @param facts The facts of the entity.
 *
 * @returns The flags the facts carry, from the flag mask and the type names together.
 */
export function typeFlagsOfFacts(facts: AppearanceEntityFacts | undefined): number {
  if (facts === undefined) {
    return 0
  }

  let flags = facts.typeFlags ?? 0

  for (const type of facts.types ?? []) {
    flags = flags | objectTypeFlagOf(type)
  }

  return flags
}

/**
 * Builds the world of a level from the places of its entities.
 *
 * @remarks
 * The DLF carries the positions and the orientations of the entities. It does not carry the groups and the type flags,
 * which are set by the scripts at the first load: the cross-entity lookups of the editor answer the places and the
 * existence from the DLF, and leave the groups and the types to a caller that knows them. The current entity keeps its
 * own groups and types from its scripts, so the `SELF` queries are complete.
 *
 * @param map The level whose entities the world can look up.
 *
 * @returns The world of the level.
 */
export function appearanceWorldOfMap(map: Pick<ArxMap, 'entities'>): AppearanceWorld {
  const byId = new Map<string, AppearanceEntityFacts>()

  for (const entity of map.entities) {
    const id = asciiLowerCaseOf(entityNameOf(entity))

    if (!byId.has(id)) {
      byId.set(id, {
        position: entity.position,
        yaw: entity.orientation.b,
      })
    }
  }

  return {
    entityOf: (id): AppearanceEntityFacts | undefined => {
      return byId.get(asciiLowerCaseOf(id))
    },
  }
}
