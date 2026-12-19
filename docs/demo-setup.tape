# VHS tape — renders docs/demo-setup.gif and docs/demo-setup.mp4: one command
# registers the server and the skill in every AI tool on the machine.
# Re-render from the repo root with: vhs docs/demo-setup.tape
# Needs `jlcpcb-parts` on PATH (see docs/demo.tape). --dry-run writes nothing.
Output docs/demo-setup.gif
Output docs/demo-setup.mp4

Set Shell bash
Set FontSize 16
Set Width 1500
Set Height 700
Set Padding 24
Set TypingSpeed 40ms
Set Theme "Catppuccin Mocha"
Set WindowBar Colorful

Hide
Type "cd ~ && clear"
Enter
Show

Type "# What would setup touch on this machine?"
Enter
Sleep 1s
Type "jlcpcb-parts setup --dry-run"
Sleep 600ms
Enter
Sleep 7s
Type "clear"
Enter
Type "# Is everything it needs in place?"
Enter
Sleep 800ms
Type "jlcpcb-parts doctor"
Sleep 600ms
Enter
Sleep 9s
