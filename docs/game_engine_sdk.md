# Strategy Game-Mod SDK & External Engine Integration Guide (`v1.5`)

`CompetitionSimulatorGeopoliticworld` separates all geopolitical scoring math (`packages/core/src/`) from UI rendering so you can embed the exact same simulation rules in **Web/TypeScript**, **Python**, **Unity (C#)**, or **Godot (GDScript)**.

---

## 1. Action Card Catalog (`ACTION_CARDS`, Default 3 AP / Turn)

| `cardId` | AP Cost | Dimension | Level | Regime | Strategic Trade-Off |
|---|---:|---|---|---|---|
| `tech_breakthrough` | 2 | `D1` | `L3` | `win_win` | Long-half-life frontier tech / space investment |
| `supply_chain_fortify` | 2 | `D2` | `L2` | `unilateral` | Strengthens domestic manufacturing without lose-lose blowback |
| `energy_resilience` | 1 | `D3` | `L2` | `unilateral` | Low-cost energy grid & mineral resilience boost |
| `strategic_deterrence` | 2 | `D4` | `L2` | `zero_sum` | Direct military / orbital deterrence spread push |
| `proxy_courtship` | 1 | `D4/D5` | `L2` | `zero_sum` | Shifts a chosen `targetProxyIso` (`+14 dSec / +12 dEco`) via single-channel leverage |
| `sanction_embargo` | 2 | `D2` | `L3` | `lose_lose` | High damage to rival `D2` at self-inflicted trade cost |
| `cognitive_resilience` | 1 | `D6` | `L2` | `zero_sum` | Boosts narrative soft power & disaster resilience |

## 2. Victory & Ending Conditions (`evaluateGameOutcome`)

- **`systemic_collapse`**: Either superpower's composite score or `D6` resilience drops below `collapseThreshold` (default `52.0`).
- **`hegemony`**: Play has moved the gap `A - B` toward one side by `hegemonyGain` (default `1.75`), from turn `hegemonyMinTurn` (default `3`). The gap is compared with what it would be on the same date had nobody acted, so a wide opening gap does not count; see `metrics.gain`. This replaces `hegemonySpread`, which is now ignored.
- **`coalition_lock`**: Either side strongly aligns (`|composite| >= 35`) at least `coalitionRatio` (default `78%`) of non-core proxies.
- **`turn_limit_lead` / `cold_stalemate`**: At `maxTurns` (default `8`), the side that moved the gap its way through play wins, even if it is still behind overall. A gain below `stalemateGain` (default `0.5`) is a draw.

---

## 3. JSON-Lines Stdio RPC Bridge (`scripts/engine_bridge.mjs`)

Any external game engine can spawn `node scripts/engine_bridge.mjs` and exchange newline-delimited JSON requests/responses:

```json
{"id": 1, "method": "init", "params": {"scenarioPath": "scenarios/game_mod_template.json", "seed": 2026}}
{"id": 2, "method": "play_cards", "params": {"actor": "A", "cards": [{"cardId": "tech_breakthrough"}, {"cardId": "proxy_courtship", "targetProxyIso": "JUP"}], "aiPolicy": "weakest"}}
{"id": 3, "method": "outcome", "params": {"maxTurns": 8}}
{"id": 4, "method": "save"}
```

Supported methods: `ping`, `list_cards`, `init`, `snapshot`, `play_cards`, `step_turn`, `outcome`, `undo`, `save`, `load`.

### Python Example
Run the included working client:
```bash
python3 examples/python_bridge_demo.py
```

### Unity (C#) Integration Snippet
```csharp
var psi = new System.Diagnostics.ProcessStartInfo("node", "scripts/engine_bridge.mjs") {
    RedirectStandardInput = true,
    RedirectStandardOutput = true,
    UseShellExecute = false,
    CreateNoWindow = true
};
var proc = System.Diagnostics.Process.Start(psi);
proc.StandardInput.WriteLine("{\"id\":1,\"method\":\"init\",\"params\":{\"scenarioPath\":\"scenarios/game_mod_template.json\"}}");
string jsonResp = proc.StandardOutput.ReadLine();
```

### Godot 4 (GDScript) Integration Snippet
```gdscript
var output := []
var cmd := 'echo \'{"id":1,"method":"ping"}\' | node scripts/engine_bridge.mjs'
OS.execute("bash", ["-c", cmd], output)
var parsed = JSON.parse_string(output[0])
```
