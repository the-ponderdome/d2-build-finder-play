// Phase 2 hook: the signed-in player's own inventory.
//
// Not built yet. The plan: sign in with Bungie (OAuth), read the profile's
// inventories and collections through the Bungie.net API, and turn the item
// hashes into piece ids from data/d2.json. The finder already accepts the
// result: findBuilds(model, { owned }) only suggests exotics in that set.
//
// Returns a Set of piece ids the player owns, or null when nobody is signed
// in (no filter).
export async function loadOwned() {
  return null;
}
