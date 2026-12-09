# Launch Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/wulanadelia818-wq/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/wulanadelia818-wq/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar for the [make.fun](https://make.fun) bounty "Build the best token launch radar". It reads a snapshot of DeFi protocols, finds the ones with no token yet, values each at what its tokened peers are worth per dollar of TVL, and writes a static dashboard with a farm plan for every protocol.

Run: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json` (Node 22.18+). The method is described in `lib/model.ts`. MIT licensed.
