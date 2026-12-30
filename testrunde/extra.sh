# Dieselben Fahrten mit und ohne Weglassen von Verdecktem; Unterschiede zwischen an und aus sind Fehler
V="kirche:322,0.55,312,372,8,258,60,15"; W="rathaus:330,0.55,325,331,2.6,357,60,8"
node tools/motion.ts --frames 30 --out shots/runde/an --query "verdecktes=" "$V" "$W"
node tools/motion.ts --frames 30 --out shots/runde/aus "$V" "$W"
