/** Width and height in blocks of a grown one, for everything that is drawn as a box. */
const SIZES: Record<string, [width: number, height: number]> = {
  allay: [0.35, 0.6], area_effect_cloud: [1, 0.5], armadillo: [0.7, 0.65], armor_stand: [0.5, 1.975], arrow: [0.5, 0.5], axolotl: [0.75, 0.42],
  bat: [0.5, 0.9], bee: [0.7, 0.6], blaze: [0.6, 1.8], bogged: [0.6, 1.99], breeze: [0.6, 1.77], camel: [1.7, 2.375], cat: [0.6, 0.7],
  cave_spider: [0.7, 0.5], chicken: [0.4, 0.7], cod: [0.5, 0.3], cow: [0.9, 1.4], creaking: [0.9, 2.7], creeper: [0.6, 1.7], dolphin: [0.9, 0.6],
  donkey: [1.3964844, 1.5], drowned: [0.6, 1.95], egg: [0.25, 0.25], elder_guardian: [1.9975, 1.9975], end_crystal: [2, 2],
  ender_dragon: [16, 8], ender_pearl: [0.25, 0.25], enderman: [0.6, 2.9], endermite: [0.4, 0.3], evoker: [0.6, 1.95], evoker_fangs: [0.5, 0.8],
  experience_bottle: [0.25, 0.25], experience_orb: [0.5, 0.5], eye_of_ender: [0.25, 0.25], falling_block: [0.98, 0.98], fireball: [1, 1],
  firework_rocket: [0.25, 0.25], fox: [0.6, 0.7], frog: [0.5, 0.5], ghast: [4, 4], giant: [3.6, 12], glow_squid: [0.8, 0.8], goat: [0.9, 1.3],
  guardian: [0.85, 0.85], hoglin: [1.3964844, 1.4], horse: [1.3964844, 1.6], husk: [0.6, 1.95], illusioner: [0.6, 1.95], iron_golem: [1.4, 2.7],
  item: [0.25, 0.25], llama: [0.9, 1.87], magma_cube: [0.52, 0.52], minecart: [0.98, 0.7], mooshroom: [0.9, 1.4], mule: [1.3964844, 1.6],
  ocelot: [0.6, 0.7], panda: [1.3, 1.25], parrot: [0.5, 0.9], phantom: [0.9, 0.5], pig: [0.9, 0.9], piglin: [0.6, 1.95], piglin_brute: [0.6, 1.95],
  pillager: [0.6, 1.95], player: [0.6, 1.8], polar_bear: [1.4, 1.4], pufferfish: [0.7, 0.7], rabbit: [0.4, 0.5], ravager: [1.95, 2.2],
  salmon: [0.7, 0.4], sheep: [0.9, 1.3], shulker: [1, 1], shulker_bullet: [0.3125, 0.3125], silverfish: [0.4, 0.3], skeleton: [0.6, 1.99],
  skeleton_horse: [1.3964844, 1.6], slime: [0.52, 0.52], small_fireball: [0.3125, 0.3125], sniffer: [1.9, 1.75], snow_golem: [0.7, 1.9],
  snowball: [0.25, 0.25], spectral_arrow: [0.5, 0.5], spider: [1.4, 0.9], squid: [0.8, 0.8], stray: [0.6, 1.99], strider: [0.9, 1.7],
  tadpole: [0.4, 0.3], tnt: [0.98, 0.98], trader_llama: [0.9, 1.87], trident: [0.5, 0.5], tropical_fish: [0.5, 0.4], turtle: [1.2, 0.4],
  vex: [0.4, 0.8], villager: [0.6, 1.95], vindicator: [0.6, 1.95], wandering_trader: [0.6, 1.95], warden: [0.9, 2.9], witch: [0.6, 1.95],
  wither: [0.9, 3.5], wither_skeleton: [0.7, 2.4], wither_skull: [0.3125, 0.3125], wolf: [0.6, 0.85], zoglin: [1.3964844, 1.4],
  zombie: [0.6, 1.95], zombie_horse: [1.3964844, 1.6], zombie_villager: [0.6, 1.95], zombified_piglin: [0.6, 1.95],
}
const UNKNOWN: [number, number] = [0.6, 1.8]

export const sizeOf = (type: string, isBaby: boolean): [width: number, height: number] =>
  (SIZES[type] ?? UNKNOWN).map((value) => (isBaby ? value / 2 : value)) as [number, number]
