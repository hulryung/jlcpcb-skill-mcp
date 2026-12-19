# VHS tape — renders docs/demo-kicad.gif and docs/demo-kicad.mp4: a KiCad 10
# design variant, then the chosen parts imported into the project's libraries.
# Re-render from the repo root with: vhs docs/demo-kicad.tape
# Needs `jlcpcb-parts` on PATH (see docs/demo.tape), the kicad-lcsc-manager
# plugin, and a KiCad 10 project with a "Lite" variant in ~/jlc-demo/esp32c3-sensor
# (tests/fixtures/kicad/kicad10-variant.kicad_sch plus a .kicad_pro file).
Output docs/demo-kicad.gif
Output docs/demo-kicad.mp4

Set Shell bash
Set FontSize 16
Set Width 1500
Set Height 900
Set Padding 24
Set TypingSpeed 40ms
Set Theme "Catppuccin Mocha"
Set WindowBar Colorful

Hide
Type "cd ~/jlc-demo/esp32c3-sensor && rm -rf libs *-lib-table && clear"
Enter
Show

Type "# The Lite build: R1 becomes 22k and is not fitted"
Enter
Sleep 1s
Type "jlcpcb-parts analyze . --variant Lite"
Sleep 600ms
Enter
Sleep 6s
Type "clear"
Enter
Type "# Put the chosen parts into the project's KiCad libraries"
Enter
Sleep 800ms
Type "jlcpcb-parts import C25804 C6186 C2838500 --project ."
Sleep 600ms
Enter
Sleep 22s
Type "jlcpcb-parts import C25804 --project .   # again: kept, not replaced"
Sleep 600ms
Enter
Sleep 7s
