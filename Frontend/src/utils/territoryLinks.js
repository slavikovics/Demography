// Collect territory_id -> Russian name from any tool previews in conversation
export function collectTerritoryNames(messages) {
  const names = new Map();
  (messages || []).forEach((m) => {
    (m.parts || []).forEach((part) => {
      if (part.type !== 'tool' || !part.preview) return;
      for (const match of part.preview.matchAll(/"id":\s*(\d+),\s*"name_ru":\s*"([^"]+)"/g)) {
        names.set(Number(match[1]), match[2]);
      }
    });
  });
  return names;
}

// Extract unique map-eligible districts referenced in a single assistant message's tool calls
export function extractMapTerritoriesFromMessage(message, districtNameById, maxItems = 8) {
  if (!message || !districtNameById || districtNameById.size === 0) return [];
  const seen = new Set();
  const out = [];

  const pushIfMapped = (rawId) => {
    if (out.length >= maxItems) return;
    const id = Number(rawId);
    if (!Number.isInteger(id) || seen.has(id) || !districtNameById.has(id)) return;
    seen.add(id);
    out.push({ id, name: districtNameById.get(id) });
  };

  (message.parts || []).forEach((part) => {
    if (part.type !== 'tool') return;
    const args = part.arguments || {};
    if (args.territory_id !== undefined) pushIfMapped(args.territory_id);
    if (Array.isArray(args.territory_ids)) args.territory_ids.forEach(pushIfMapped);

    if (typeof part.preview === 'string' && part.preview.length > 0) {
      for (const match of part.preview.matchAll(/"(?:id|territory_id)"\s*:\s*(\d+)/g)) {
        pushIfMapped(match[1]);
        if (out.length >= maxItems) break;
      }
    }
  });

  return out;
}
