/**
 * Pure list-reordering helpers that map drag-and-drop or step moves
 * (including while a filter is active) onto the full ordered ID list.
 */

export function reorderIdsByDrop(
  allIds: string[],
  sourceId: string,
  targetId: string,
): string[] | null {
  if (!sourceId || !targetId || sourceId === targetId) return null;
  const fromIdx = allIds.indexOf(sourceId);
  const toIdx = allIds.indexOf(targetId);
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return null;

  const next = [...allIds];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export function reorderIdsByStep(
  allIds: string[],
  visibleIds: string[],
  visibleIndex: number,
  delta: -1 | 1,
): string[] | null {
  const targetVisibleIndex = visibleIndex + delta;
  if (
    visibleIndex < 0 ||
    visibleIndex >= visibleIds.length ||
    targetVisibleIndex < 0 ||
    targetVisibleIndex >= visibleIds.length
  ) {
    return null;
  }

  const sourceId = visibleIds[visibleIndex];
  const targetId = visibleIds[targetVisibleIndex];
  const sourceAllIdx = allIds.indexOf(sourceId);
  const targetAllIdx = allIds.indexOf(targetId);
  if (sourceAllIdx < 0 || targetAllIdx < 0 || sourceAllIdx === targetAllIdx) {
    return null;
  }

  const next = [...allIds];
  [next[sourceAllIdx], next[targetAllIdx]] = [
    next[targetAllIdx],
    next[sourceAllIdx],
  ];
  return next;
}
