#!/usr/bin/env bash
# The stages of a build, measured where they run (docs/kpi.md, "What a build takes"). Source this file:
#
#   tsaot_stage NAME COMMAND...      runs COMMAND, a program (no shell function); NAME is export, analyze, runtime, compile or link
#   tsaot_stage_file NAME FILE...    notes the bytes of what a stage wrote: ir, c
#
# Without TSAOT_STAGES they run the command and note nothing. With TSAOT_STAGES=<directory> each command is counted (Linux: perf
# and /usr/bin/time, scripts/ci_linux_setup.sh kpi) and adds a line to <directory>/stages.tsv: the stage, its instructions, its
# seconds, its largest resident size in KB. A stage that runs in several commands has several lines. Node runs the exporter on one
# thread and with fixed seeds then: the count repeats to 0.03%, where its compiler's and its collector's threads make it 0.3%.
# With TSAOT_STAGES_FUNCTIONS=1 the exporter and the analyzer run once more, for what each of their functions takes:
# export.cpuprofile (time, sampled) and analyze.perf (instructions, sampled), which scripts/kpi_functions.py reads. Each is made of
# about the same number of samples, whatever the program.

tsaot_stage() {
  if [[ -z "${TSAOT_STAGES:-}" ]]; then shift; "$@"; return; fi
  local name="$1" t="$TSAOT_STAGES" n e every status=0; shift
  mkdir -p "$t"
  local run=("$@")
  if [[ "$name" == export && "$1" == node ]]; then run=(node --predictable --predictable-gc-schedule --hash-seed=1 --random-seed=1 "${@:2}"); fi
  perf stat -x, -e instructions:u -o "$t/$name.stat" /usr/bin/time -f '%e %M' -o "$t/$name.time" "${run[@]}" || status=$?
  [[ "$status" == 0 ]] || return "$status"
  n="$(awk -F, '/instructions/{print $1}' "$t/$name.stat")"
  printf '%s\t%s\t%s\n' "$name" "$n" "$(tail -1 "$t/$name.time" | tr ' ' '\t')" >> "$t/stages.tsv"
  if [[ "${TSAOT_STAGES_FUNCTIONS:-0}" == 1 ]]; then
    case "$name" in
      export)
        e="$(tail -1 "$t/$name.time")"; e="${e%%.*}"; every=$((e * 25)); (( every > 100 )) || every=100
        node --predictable --predictable-gc-schedule --hash-seed=1 --random-seed=1 --cpu-prof --cpu-prof-interval "$every" --cpu-prof-dir="$t" --cpu-prof-name=export.cpuprofile "${@:2}" > /dev/null 2>&1 || return ;;
      analyze)
        every=$((n / 200000 | 1)); (( every > 10007 )) || every=10007
        perf record -q -e instructions:u -c "$every" -o "$t/analyze.perf" "$@" > /dev/null 2>&1 || return ;;
    esac
  fi
}
tsaot_stage_file() {
  [[ -n "${TSAOT_STAGES:-}" ]] || return 0
  printf '%s\t%s\n' "$1" "$(cat "${@:2}" | wc -c | tr -d ' ')" >> "$TSAOT_STAGES/files.tsv"
}
