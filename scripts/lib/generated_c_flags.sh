#!/usr/bin/env bash
# Generated C uses bounded argument buffers and can omit the stack canary.
# Keep the compiler's own settings for explicit protection and sanitizer builds.
tsaot_generated_stack_flags() {
  if [[ "${TSAOT_STACK_PROTECTOR:-0}" != 1 ]]; then
    case "$*" in
      *-fstack-protector*|*-fno-stack-protector*|*-fsanitize=*) ;;
      *) printf '%s' -fno-stack-protector ;;
    esac
  fi
  return 0
}
