import { readFileSync } from 'node:fs'
for (const phase of process.argv.slice(2)) {
	const rows = readFileSync(phase, 'utf8')
		.trim()
		.split('\n')
		.map((l) => JSON.parse(l))
	const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
	if (rows.every(row => row.clickAfter !== undefined)) {
		console.log(phase, 'clickAfter', median(rows.map(row => row.clickAfter)), 'bytes', median(rows.map(row => row.bytes)),
			'national', rows.filter(row => row.national).length, '/', rows.length)
		continue
	}
	const measurements = rows.filter(row => row.stage)
	const runs = rows.filter(row => row.scenario)
	console.log(phase, 'first map ready tasks longest heap bytes requests dom input')
	for (const [key, samples] of Object.entries(Object.groupBy(runs, (r) => r.scenario + '-' + r.visit)))
		console.log(
			key,
			...['first', 'map', 'ready', 'tasks', 'longest', 'heap', 'bytes', 'requests', 'dom'].map((k) =>
				median(samples.map((r) => r[k])),
			),
			median(samples.flatMap((r) => r.input)),
		)
	for (const [key, group] of Object.entries(Object.groupBy(measurements, row => row.visit + '-' + row.stage))) {
		console.log(key, 'heap MiB', median(group.map(row => row.heap)), 'documents', median(group.map(row => row.documents)))
	}
	for (const [visit, samples] of Object.entries(Object.groupBy(runs.filter(r => r.peakMiB), r => r.visit))) {
		console.log(visit, 'sampled page JS peak MiB', median(samples.map(r => r.peakMiB)))
	}
}
