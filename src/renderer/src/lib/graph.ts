import type { GitGraphCommit } from '../../../preload/index.d'

export const GRAPH_ROW_HEIGHT = 40
export const GRAPH_LANE_WIDTH = 18
export const GRAPH_LEFT_PAD = 12

export const LANE_COLORS = [
  '#5b8cff',
  '#3fb950',
  '#a371f7',
  '#e3b341',
  '#f85149',
  '#39c5cf',
  '#f778ba',
  '#8b949e'
]

export interface GraphNode {
  oid: string
  row: number
  lane: number
  colorIndex: number
}

export interface GraphSegment {
  d: string
  colorIndex: number
}

export interface GraphLayout {
  nodes: Map<string, GraphNode>
  segments: GraphSegment[]
  width: number
  laneCount: number
}

export const laneX = (lane: number): number => GRAPH_LEFT_PAD + lane * GRAPH_LANE_WIDTH
export const rowY = (row: number): number => row * GRAPH_ROW_HEIGHT + GRAPH_ROW_HEIGHT / 2

/**
 * Assigns lanes to commits in topological order and produces SVG path data
 * for branch lines and merge connectors. HEAD is anchored to lane 0.
 */
export function buildGraphLayout(commits: GitGraphCommit[], headOid = ''): GraphLayout {
  const indexByOid = new Map<string, number>()
  commits.forEach((commit, index) => indexByOid.set(commit.oid, index))

  const activeLanes: (string | null)[] = []
  const activeAfter: (string | null)[][] = []
  const nodes = new Map<string, GraphNode>()
  const firstNodeRow = new Map<number, number>()
  const segments: GraphSegment[] = []
  const mergeTargets: number[][] = []

  if (headOid && indexByOid.has(headOid)) {
    activeLanes[0] = headOid
  }

  const findLane = (oid: string): number => activeLanes.indexOf(oid)
  const allocateLane = (exclude: number): number => {
    const free = activeLanes.findIndex((value, index) => value === null && index !== exclude)
    if (free >= 0) return free
    activeLanes.push(null)
    return activeLanes.length - 1
  }

  for (let row = 0; row < commits.length; row++) {
    const commit = commits[row]
    let lane = findLane(commit.oid)
    if (lane < 0) lane = allocateLane(-1)
    for (let l = 0; l < activeLanes.length; l++) {
      if (activeLanes[l] === commit.oid) activeLanes[l] = null
    }

    const parents = commit.parents
      .map((oid) => ({ oid, row: indexByOid.get(oid) }))
      .filter((item): item is { oid: string; row: number } =>
        item.row !== undefined && item.row > row
      )

    const targets: number[] = []
    parents.forEach((parent, parentIndex) => {
      const existing = findLane(parent.oid)
      if (existing >= 0) {
        if (existing !== lane) targets.push(existing)
        return
      }
      if (parentIndex === 0) {
        activeLanes[lane] = parent.oid
        return
      }
      const targetLane = allocateLane(lane)
      activeLanes[targetLane] = parent.oid
      if (targetLane !== lane) targets.push(targetLane)
    })

    nodes.set(commit.oid, { oid: commit.oid, row, lane, colorIndex: lane % LANE_COLORS.length })
    if (!firstNodeRow.has(lane)) firstNodeRow.set(lane, row)
    mergeTargets.push(targets)
    activeAfter.push([...activeLanes])
  }

  for (let row = 0; row < commits.length - 1; row++) {
    const fromNode = nodes.get(commits[row].oid)
    if (!fromNode) continue
    const targets = mergeTargets[row]
    const targetSet = new Set(targets)
    const lanes = activeAfter[row]

    for (let lane = 0; lane < lanes.length; lane++) {
      if (lanes[lane] === null || targetSet.has(lane)) continue
      if (row < (firstNodeRow.get(lane) ?? 0)) continue
      const x = laneX(lane)
      segments.push({
        d: `M ${x} ${rowY(row)} L ${x} ${rowY(row + 1)}`,
        colorIndex: lane % LANE_COLORS.length
      })
    }

    const x1 = laneX(fromNode.lane)
    const y1 = rowY(row)
    const y2 = rowY(row + 1)
    const midY = (y1 + y2) / 2
    for (const targetLane of targets) {
      const x2 = laneX(targetLane)
      segments.push({
        d: `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`,
        colorIndex: fromNode.colorIndex
      })
    }
  }

  const laneCount = Math.max(activeLanes.length, 1)
  return {
    nodes,
    segments,
    width: GRAPH_LEFT_PAD * 2 + (laneCount - 1) * GRAPH_LANE_WIDTH + 16,
    laneCount
  }
}
