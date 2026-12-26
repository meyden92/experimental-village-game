cd ~/work; rm -f fertig; P=~/bl/.venv/bin/python
[ "$1" = v ] && $P auge_form.py >/dev/null 2>&1 && $P vox2.py >v.log 2>&1
$P low.py 40000 low.blend >low.log 2>&1; bash koerper.sh b 2048 >k.log 2>&1; touch fertig
