P=~/bl/.venv/bin/python
if [ "$1" = b ]; then $P nbake.py hoch 2048 >nb1.log 2>&1 & $P nbake.py kopf 2048 >nb2.log 2>&1 & $P bake.py ${2:-2048} 2>&1 | grep -E "weit|Err|Kill"; wait; $P nmisch.py; fi
$P farbe.py & $P auge.py & wait
$P rig.py 2>&1 | grep -E "Err|line"; $P schau.py 2>&1 | grep Err; $P haare.py 380000; BL=fell.blend $P gesicht.py a.jpg
