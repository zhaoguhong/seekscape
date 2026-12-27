import type { Language } from './i18n.ts'

type Text = Record<Language, string>

// A place can illustrate more than one answer. IDs follow the theme's
// display order and do not imply a route between the selected places.
export const themeChoices: Record<string, { question: Text; choices: { name: Text; ids: string[] }[] }> = {
	'suzhou-gardens': {
		question: { zh: '第一次去苏州，九座园林怎么选？', en: 'Which of Suzhou’s nine gardens should you visit first?' },
		choices: [
			{
				name: { zh: '相邻三园', en: 'Three close together' },
				ids: ['osm-w468359738', 'osm-w44679451', 'osm-w492151336'],
			},
			{ name: { zh: '看假山', en: 'Rockeries' }, ids: ['osm-w492154599', 'osm-w44679451', 'osm-w492151336'] },
			{
				name: { zh: '看水景', en: 'Pond views' },
				ids: ['osm-w468359738', 'osm-w44679452', 'osm-w206076966', 'osm-w405399687'],
			},
			{
				name: { zh: '城内八园', en: 'Eight city gardens' },
				ids: [
					'osm-w468359738',
					'osm-w420034522',
					'osm-w44679452',
					'osm-w492154599',
					'osm-w492154541',
					'osm-w44679451',
					'osm-w206076966',
					'osm-w492151336',
				],
			},
		],
	},
	'west-lake-ten': {
		question: { zh: '西湖十景里，你最想看哪一幕？', en: 'Which of West Lake’s Ten Scenes catches your eye?' },
		choices: [
			{
				name: { zh: '湖上四季', en: 'Four seasons' },
				ids: ['osm-n1468743791', 'osm-w975710351', 'osm-n1468743804', 'osm-n1468743794'],
			},
			{ name: { zh: '赏荷观鱼', en: 'Lotus and carp' }, ids: ['osm-w975710351', 'osm-w975340430'] },
			{ name: { zh: '听鸟鸣和晚钟', en: 'Birdsong and bells' }, ids: ['osm-r13132005', 'osm-n1468743757'] },
			{
				name: { zh: '远山与塔影', en: 'Peaks and pagodas' },
				ids: ['osm-n1468743763', 'osm-w975360504', 'osm-w975360503'],
			},
		],
	},
	'guilin-hills': {
		question: { zh: '桂林的山，在城里看还是沿江看？', en: 'Where would you like to see Guilin’s peaks?' },
		choices: [
			{
				name: { zh: '桂林城内的山', en: 'Hills in the city' },
				ids: ['elephant-trunk-hill', 'jingjiang-princes-palace'],
			},
			{ name: { zh: '漓江两岸的峰林', en: 'Peaks along the Li River' }, ids: ['li-river', 'osm-n9921956319'] },
		],
	},
	'shanxi-timber': {
		question: { zh: '看山西古建，想先看哪种木结构？', en: 'Which timber structures in Shanxi interest you most?' },
		choices: [
			{ name: { zh: '五台县的两座唐殿', en: 'Two Tang halls' }, ids: ['osm-n4519464454', 'osm-n4519464453'] },
			{ name: { zh: '殿檐与木塔的斗拱', en: 'Timber brackets' }, ids: ['osm-n4519464453', 'osm-w656639312'] },
			{ name: { zh: '高塔与悬崖楼阁', en: 'Pagoda and cliffside halls' }, ids: ['osm-w656639312', 'osm-n1946786157'] },
		],
	},
	'quanzhou-port': {
		question: { zh: '在泉州，哪里还能看出宋元海港的模样？', en: 'Where can you trace Quanzhou’s medieval port?' },
		choices: [
			{ name: { zh: '开元寺与清净寺', en: 'Temple and mosque' }, ids: ['osm-w229531797', 'osm-w1309514758'] },
			{
				name: { zh: '城外的两座石桥', en: 'Two stone bridges' },
				ids: ['overture-b4a6db8e-77f7-4315-aa05-89ab3d58929d', 'osm-w630814415'],
			},
		],
	},
	'yellow-river': {
		question: { zh: '黄河沿岸，哪种河景最吸引你？', en: 'Which landscapes along the Yellow River would you choose?' },
		choices: [
			{
				name: { zh: '蜿蜒的河湾', en: 'River bends' },
				ids: [
					'sha-po-tou-tourist-scenic-area',
					'lao-niu-wan-huang-he-grand-canyon-tourist-area',
					'huang-he-qian-kun-wan-scenic-area',
				],
			},
			{
				name: { zh: '峡谷与瀑布', en: 'Gorges and falls' },
				ids: [
					'huang-he-grand-canyon-tourist-area',
					'lao-niu-wan-huang-he-grand-canyon-tourist-area',
					'hukou-waterfalls-shaanxi-huang-he-hu-kou-pu-bu-lv',
				],
			},
			{
				name: { zh: '沙丘与河口湿地', en: 'Dunes and delta wetlands' },
				ids: ['sha-po-tou-tourist-scenic-area', 'huang-he-kou-sheng-tai-tourist-area'],
			},
		],
	},
	'water-towns': {
		question: { zh: '逛江南水乡，六座古镇各有什么看头？', en: 'What draws you to Jiangnan’s six canal towns?' },
		choices: [
			{
				name: { zh: '小桥与河埠', en: 'Bridges and landings' },
				ids: ['zhouzhuang-ancient-town-scenic-area', 'osm-w807948826', 'xitang-ancient-town-tourist-scenic-area'],
			},
			{
				name: { zh: '临水人家', en: 'Waterside homes' },
				ids: ['wuzhen-ancient-town-tourist-area', 'nanxun-ancient-town-scenic-area'],
			},
			{
				name: { zh: '园林与大宅', en: 'Gardens and mansions' },
				ids: ['wujiang-tongli-ancient-town-scenic-area', 'nanxun-ancient-town-scenic-area'],
			},
		],
	},
	'silk-corridor': {
		question: {
			zh: '沿丝路向西，哪里还留着唐塔和古城？',
			en: 'What survives along the Silk Roads west from Chang’an?',
		},
		choices: [
			{ name: { zh: '长安的两座唐塔', en: 'Chang’an’s Tang pagodas' }, ids: ['osm-w92223044', 'osm-w1284311674'] },
			{ name: { zh: '关塞与城墙', en: 'Frontier pass and city walls' }, ids: ['osm-w137150764', 'osm-w187178575'] },
			{ name: { zh: '吐鲁番的两座古城', en: 'Turpan’s oasis cities' }, ids: ['osm-r2440711', 'osm-w187178575'] },
		],
	},
	macao: {
		question: { zh: '逛澳门老城，哪些细节值得留意？', en: 'What should you look for in historic Macao?' },
		choices: [
			{ name: { zh: '庙宇与教堂遗迹', en: 'Temple and church façade' }, ids: ['wd-q2149114', 'wd-q1551411'] },
			{ name: { zh: '石雕与铺地花纹', en: 'Carvings and paving' }, ids: ['wd-q1551411', 'wd-q837935'] },
			{ name: { zh: '老城广场与炮台', en: 'Square and fortress' }, ids: ['wd-q837935', 'wd-q838085'] },
		],
	},
	'world-bridges': {
		question: { zh: '这些世界名桥都有哪些巧思？', en: 'What makes these famous bridges worth a closer look?' },
		choices: [
			{ name: { zh: '看桥塔', en: 'Bridge towers' }, ids: ['wd-q44440', 'wd-q83125'] },
			{ name: { zh: '缆索与吊杆', en: 'Cables and hangers' }, ids: ['wd-q44440', 'wd-q54495'] },
			{ name: { zh: '桥上的商铺', en: 'Shops on bridges' }, ids: ['wd-q208633', 'wd-q52505'] },
			{ name: { zh: '看石拱', en: 'Stone arches' }, ids: ['wd-q208633', 'wd-q52505', 'osm-w564558214'] },
		],
	},
}
