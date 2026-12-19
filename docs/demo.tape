# VHS tape — renders docs/demo.gif and docs/demo.mp4: a whole BOM picked from the shell.
# Re-render from the repo root with: vhs docs/demo.tape
# Needs `jlcpcb-parts` on PATH (a two-line shell script that runs
# `node dist-plugin/index.mjs "$@"`) and a board in ~/jlc-demo/esp32c3-sensor
# (copy examples/esp32c3-sensor there). The data is live, so figures differ per run.
Output docs/demo.gif
Output docs/demo.mp4

Set Shell bash
Set FontSize 16
Set Width 1500
Set Height 1080
Set Padding 24
Set TypingSpeed 40ms
Set Theme "Catppuccin Mocha"
Set WindowBar Colorful

Hide
Type "cd ~/jlc-demo/esp32c3-sensor && clear"
Enter
Show

Type "# A KiCad schematic in, a costed JLCPCB BOM out"
Enter
Sleep 1.2s
Type "jlcpcb-parts suggest . --qty 20"
Sleep 600ms
Enter
Sleep 12s
Sleep 9s
