# StillKnows

**Same score today. Different memory next week.** A prototype tutor for force and motion that forecasts what you will still know, schedules practice from that forecast, and checks you later with all help off.

**Status, plainly:** a working prototype that runs locally. No student has used it in a study. There is no evidence yet that it improves learning. In our own [simulation](docs/EVALUATION.md), the current scheduler usually does **not** beat cramming or fixed spacing when everyone is tested after a shared quiz date.

![Landing page: a 3D average brain beside the headline](docs/screenshots/landing.png)

![A labelled simulation comparing two practice schedules, shown as two glowing average brains](docs/screenshots/story.png)

## The problem

A gradebook records whether an answer was right today, not whether it will be right next month without help. In one experiment, restudying beat self-testing after five minutes and lost a week later ([Roediger & Karpicke 2006](https://doi.org/10.1111/j.1467-9280.2006.01693.x)). In a high school trial, an unguarded AI tutor raised practice scores, and students did worse once it was removed ([Bastani et al. 2025](https://doi.org/10.1073/pnas.2422633122)).

## What it does

1. You answer alone, and say how sure you are. "I don't know yet" is allowed.
2. A wrong answer is matched to a likely misconception. Hints open only after you try, and fade.
3. Each skill gets a memory half-life and a next review date.
4. At 7 and 28 days, held-back questions are asked with no hints or explanations.
5. You see your forecast, your confidence against your accuracy, what is tripping you up, and a 3D **average** brain (not yours).

| Feedback that names the wrong idea | 7-day check, help off |
| --- | --- |
| ![Feedback naming a misconception](docs/screenshots/feedback.png) | ![A 7-day check with help switched off](docs/screenshots/check.png) |

![3D average brain with memory-retrieval regions lit](docs/screenshots/brain.png)

## See it without installing

A view-only copy is at https://rajarshi51382.github.io/StillKnows/. It plays one recorded session of a scripted sample student, labelled as sample data. Answering questions yourself and the what-if explorer need the server, so run the app locally for those. The copy is the `site/` folder, rebuilt with `python scripts/build_pages.py site`.

## Host the full app

`render.yaml` describes the whole app (server and pages) as one free Render web service in demo mode: [deploy it to Render](https://render.com/deploy?repo=https://github.com/rajarshi51382/StillKnows). On the free plan the first visit after a quiet spell takes about a minute to wake up, the database is erased on every restart, and the simulated clock is shared by all visitors, so use it for demos only.

## Run it

You need 64-bit Python 3.11 or newer. The first run creates `.venv` and installs the requirements.

```powershell
# Windows
powershell -ExecutionPolicy Bypass -File run_demo.ps1
```

```sh
# macOS / Linux / Git Bash
sh run_demo.sh
```

Open http://127.0.0.1:8000/. Add a port if 8000 is taken (`-Port 8001`, or `sh run_demo.sh 8001`). We tested both scripts on Windows 11 (`run_demo.sh` in Git Bash), and `run_demo.sh` on macOS with Python 3.14. Neither was tested on Linux.

**Demo mode** (both scripts turn it on) adds buttons that move a simulated clock forward and a clearly labelled sample student ("View the simulation" at the end of the opening page, which opens a finished session so you do not have to answer the questions yourself), so you can see reviews and checks without waiting days.

By hand, without demo mode:

```powershell
py -3.11 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m stillknows.server
```

Settings (environment variables): `STILLKNOWS_DEMO=1` demo mode; `STILLKNOWS_DB` database path; `STILLKNOWS_GAMMA` strength of the brain nudge (default 0, so off); `STILLKNOWS_LLM_GRADER=1` with `ANTHROPIC_API_KEY` sends the question, rubric and your written answer to Anthropic for grading (off by default; tested with a stand-in, not against the live service).

## Check our work

Run from the repository root (Windows paths shown).

```powershell
.venv\Scripts\python -m pytest                          # 402 passed on 28 Dec 2026
.venv\Scripts\python scripts\eval\policy_sim.py         # scheduler simulation
.venv\Scripts\python scripts\eval_grader.py             # keyword grader
.venv\Scripts\python scripts\brain\relatedness_check.py # do the skill tags feel the wiring?

# wiring check: downloads ENIGMA files, then takes several minutes
.venv\Scripts\python scripts\brain\fetch_enigma.py
.venv\Scripts\python scripts\brain\centroids.py
.venv\Scripts\python scripts\brain\wiring_check.py
```

| What | Result | What it does not show |
| --- | --- | --- |
| End-to-end sessions ([tests](tests/e2e)): a real server and the real content, from first answer through the 7 and 28 day checks to deletion | Pass | Browser behaviour, which was checked by hand in Chrome, or learning |
| Real brain wiring vs 800 scrambles, predicting resting-state co-activity ([report](data/brain/wiring_check.md)) | Real beat all scrambles with the settings fixed in advance (rank correlation 0.340 on 68 regions, 0.178 on 82). With stricter length matching tried afterwards, 78 of 800 did at least as well on 68 regions | Anything about learning |
| Skill relatedness, real vs scrambled wiring | First definition: correlation about 0.999, so wiring did not matter. Redefined on non-shared regions: 0.05 and 0.60 | That the new definition predicts anything |
| Scheduler simulation ([report](docs/EVALUATION.md)) | Usually does not beat cramming or fixed spacing on a shared quiz date. Holding one practice back for quiz day helps, but still usually trails the best simple schedule (simulation only, not in the app) | Anything about real students |
| Keyword grader | 91.7% agreement on 120 held-out answers written by AI agents | Accuracy on student answers |
| Gate A: forecasting on public practice logs ([harness](stillknows/gates/README.md)) | **Not run** on real data | |
| Gate B (brain scans), Gate C (student trial) | **Not run** | |

The "Maya and Dev" comparison (4% vs 82% forecast recall a week later) is a simulation of two hand-picked schedules with hand-set model settings. It is not a result of the scheduler or of students.

## Layout

| Path | What is in it |
| --- | --- |
| `stillknows/model` | half-life forecast and review timing |
| `stillknows/server` | API, grading, question selection, SQLite |
| `stillknows/brain` | connectome diffusion and skill relatedness |
| `stillknows/gates` | Gate A replay harness |
| `content/` | skills, questions, misconceptions, brain processes with sources |
| `web/` | browser app and 3D viewer |
| `docs/` | evaluation, API contract, screenshots |
| `StillKnows-proposal.md` | the original proposal. Some figures in it are out of date; this README and the reports above are current |

## Data, licences and attribution

- **Connectome and brain surfaces:** [ENIGMA Toolbox](https://github.com/MICA-MNI/ENIGMA) (BSD 3-Clause), Larivière et al. 2021, [doi:10.1038/s41592-021-01186-4](https://doi.org/10.1038/s41592-021-01186-4). The surfaces derive from FreeSurfer's fsaverage template.
- **Fibre paths:** HCP1065 population-averaged atlas, Yeh 2022, [doi:10.1038/s41467-022-32595-4](https://doi.org/10.1038/s41467-022-32595-4), CC BY-SA 4.0. We subsampled to 9,999 paths, resampled and quantised them; the adapted file `web/brain/assets/fibres.bin` is shared under CC BY-SA 4.0.
- Data were provided in part by the Human Connectome Project, WU-Minn Consortium (Principal Investigators: David Van Essen and Kamil Ugurbil; 1U54MH091657).
- **three.js** r170, MIT licence.
- Full details: [`web/brain/assets/ATTRIBUTION.txt`](web/brain/assets/ATTRIBUTION.txt) and [`data/brain/SOURCES.md`](data/brain/SOURCES.md).

## AI disclosure

Claude (Anthropic), including Claude Code agents, was used to search the literature, draft the proposal and submission text, write much of the code and tests, draft the physics questions, misconceptions and process tags, and write the grader's test answers. The physics content and brain-region tags have not been reviewed by a teacher or a neuroscientist.
