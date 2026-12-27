import type { Language } from './i18n.ts'

const time = { zh: '山河纪', en: 'Time Atlas · in Chinese', origin: 'https://history.zhaoguhong.com' } as const
const terra = { zh: '山河图', en: 'Terra Atlas · in Chinese', origin: 'https://terraatlas.zhaoguhong.com' } as const

interface Reading {
	site: typeof time | typeof terra
	path: `/events/${string}/` | `/topics/${string}/#${string}`
	title: Record<Language, string>
	themes: string[]
	places: string[]
}

// Each question describes the linked event or section. Check the heading again
// when changing a numbered section. Never infer place links from theme membership.
export const readings: Reading[] = [
	{
		site: time,
		path: '/events/sudi/',
		title: { zh: '苏轼疏浚西湖时，挖出的淤泥去了哪里？', en: 'What did Su Shi do with the silt from West Lake?' },
		themes: ['west-lake-ten', 'west-hangzhou-water'],
		places: ['west-lake', 'osm-n1468743791'],
	},
	{
		site: terra,
		path: '/topics/china-provinces/#province-zhejiang',
		title: { zh: '西湖边的茶山与杭嘉湖平原的桑田', en: 'Tea hills by West Lake and mulberry fields on the plains' },
		themes: ['west-lake-ten', 'hangzhou-crafts'],
		places: ['west-lake', 'wd-q1514687', 'wd-q569019'],
	},
	{
		site: time,
		path: '/events/dujiangyan/',
		title: { zh: '李冰为什么要在岷江上引水？', en: 'Why did Li Bing divert water from the Min River?' },
		themes: ['qingcheng-dujiangyan', 'historic-waterworks'],
		places: ['osm-w412705835'],
	},
	{
		site: terra,
		path: '/topics/china-provinces/#province-sichuan',
		title: { zh: '岷江出山后，怎样灌溉成都平原？', en: 'How does the Min River irrigate the Chengdu Plain?' },
		themes: ['qingcheng-dujiangyan'],
		places: ['osm-w412705835'],
	},
	{
		site: terra,
		path: '/topics/china-provinces/#province-guangxi',
		title: { zh: '灵渠怎样连通湘江和漓江？', en: 'How does the Lingqu Canal link the Xiang and Li rivers?' },
		themes: ['historic-waterworks'],
		places: ['osm-r21110629'],
	},
	{
		site: time,
		path: '/topics/rivers-and-cities/#topic-paragraph-8',
		title: { zh: '江南的漕粮怎样运到通州？', en: 'How did grain reach Tongzhou from the lower Yangtze?' },
		themes: ['canal-cities'],
		places: ['osm-w1060003356', 'beijing-tongzhou-grand-canal-cultural-tourism-scenic-area'],
	},
	{
		site: terra,
		path: '/topics/transport-trade/#china-transport-module-inland-water',
		title: { zh: '京杭大运河串起了哪些水系？', en: 'Which rivers does the Grand Canal connect?' },
		themes: ['canal-cities', 'hangzhou-canal'],
		places: ['osm-w1060003356', 'beijing-tongzhou-grand-canal-cultural-tourism-scenic-area'],
	},
	{
		site: time,
		path: '/topics/silk-road/#topic-paragraph-0',
		title: { zh: '汉代使团走过河西走廊，粮草从哪里来？', en: 'How did Han envoys get supplies in the Hexi Corridor?' },
		themes: ['gansu', 'silk-corridor'],
		places: ['osm-w137150764'],
	},
	{
		site: terra,
		path: '/topics/china-terrain/#china-mountain-ranges-module-inland',
		title: { zh: '祁连山的水怎样养活河西绿洲？', en: 'How do the Qilian Mountains supply water to the Hexi oases?' },
		themes: ['gansu', 'silk-corridor'],
		places: [],
	},
	{
		site: time,
		path: '/topics/silk-road/#topic-paragraph-3',
		title: { zh: '商队出了玉门关，为什么要沿绿洲绕行？', en: 'Why did caravans follow the oases beyond Yumen Pass?' },
		themes: ['turpan-cities'],
		places: ['osm-w137150764', 'osm-r2440711', 'osm-w187178575'],
	},
	{
		site: terra,
		path: '/topics/china-provinces/#province-xinjiang',
		title: {
			zh: '坎儿井怎样把雪水送进葡萄沟？',
			en: 'How does snowmelt reach Grape Valley through underground canals?',
		},
		themes: ['turpan-cities', 'oasis-farming'],
		places: ['osm-n4219007194', 'grape-valley'],
	},
	{
		site: time,
		path: '/events/category-mogao/',
		title: { zh: '莫高窟的开窟年代有何依据？', en: 'How do we date the first Mogao caves?' },
		themes: ['hexi-caves', 'grottoes'],
		places: ['osm-n512563307'],
	},
	{
		site: time,
		path: '/events/yungang/',
		title: { zh: '谁参与了云冈石窟的开凿？', en: 'Who helped carve the Yungang Grottoes?' },
		themes: ['grottoes'],
		places: ['yungang-grottoes'],
	},
	{
		site: time,
		path: '/events/fengxian-longmen/',
		title: { zh: '龙门奉先寺的造像如何排列？', en: 'How are the figures arranged at Fengxian Temple in Longmen?' },
		themes: [],
		places: ['longmen-grottoes'],
	},
	{
		site: time,
		path: '/events/category-yingxian/',
		title: { zh: '应县木塔的暗层怎样分担重量？', en: 'How do hidden floors help support the Yingxian Wooden Pagoda?' },
		themes: ['shanxi-timber'],
		places: ['osm-w656639312'],
	},
	{
		site: time,
		path: '/events/dufu-chengdu/',
		title: { zh: '杜甫一家如何在浣花溪边安顿下来？', en: 'How did Du Fu and his family settle by Huanhua Creek?' },
		themes: ['chengdu', 'sichuan-poets'],
		places: ['osm-w299409723'],
	},
	{
		site: time,
		path: '/events/xuanzang-return/',
		title: {
			zh: '玄奘回到长安后，怎样组织译经？',
			en: 'How did Xuanzang organize the translation of Buddhist texts in Chang’an?',
		},
		themes: ['tang-pagodas', 'xian'],
		places: ['osm-w92223044'],
	},
	{
		site: time,
		path: '/events/quanzhou-office/',
		title: { zh: '宋代泉州市舶司管哪些事？', en: 'How did Song officials oversee maritime trade in Quanzhou?' },
		themes: ['quanzhou-port'],
		places: [],
	},
	{
		site: time,
		path: '/events/luoyang-bridge/',
		title: { zh: '谁出钱出力修建泉州洛阳桥？', en: 'Who helped build and pay for Luoyang Bridge in Quanzhou?' },
		themes: ['quanzhou-bridges', 'ancient-bridges'],
		places: ['overture-b4a6db8e-77f7-4315-aa05-89ab3d58929d'],
	},
	{
		site: time,
		path: '/events/ananping-bridge/',
		title: { zh: '安平桥建成后，两岸往来有何变化？', en: 'How did Anping Bridge change travel across the bay?' },
		themes: ['quanzhou-bridges'],
		places: ['osm-w630814415'],
	},
	{
		site: time,
		path: '/topics/porcelain-world/#topic-paragraph-3',
		title: { zh: '景德镇的窑工怎样分工制瓷？', en: 'How did Jingdezhen potters divide the work of making porcelain?' },
		themes: ['jingdezhen-kilns', 'longquan-jingdezhen-porcelain'],
		places: ['jingdezhen-ancient-kiln-folk-customs-museum-area', 'osm-n11738347368', 'osm-w1535223887'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#karst',
		title: {
			zh: '桂林的峰林和云南的石林是怎么形成的？',
			en: 'How did Guilin’s limestone peaks and Yunnan’s Stone Forest form?',
		},
		themes: ['guilin-hills', 'karst'],
		places: ['li-river', 'elephant-trunk-hill', 'jingjiang-princes-palace', 'stone-forest'],
	},
	{
		site: terra,
		path: '/topics/water-cycle/#module-case-guilin-karst',
		title: { zh: '雨水怎样穿过石灰岩，汇入漓江？', en: 'How does rainwater reach the Li River through limestone?' },
		themes: ['guilin-hills'],
		places: ['li-river'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#redbeds-sandstone',
		title: { zh: '丹霞山和崀山的红崖有何不同？', en: 'How do the red cliffs of Danxia and Langshan differ?' },
		themes: ['danxia'],
		places: ['danxia-mountain-scenic-area', 'mount-langshan'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#granite',
		title: { zh: '黄山的花岗岩怎样露出地面？', en: 'How did the granite of Huangshan reach the surface?' },
		themes: ['huangshan-peaks'],
		places: ['huangshan-scenic-area', 'osm-n2239653006', 'osm-n3071495422'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#volcanoes',
		title: { zh: '五大连池的熔岩怎样拦住河水？', en: 'How did lava dam a river at Wudalianchi?' },
		themes: ['volcanic-china'],
		places: ['wudalianchi-volcanic-field'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#wind',
		title: { zh: '风怎样塑造雅丹和沙丘？', en: 'How does wind shape yardangs and dunes?' },
		themes: ['desert-landforms'],
		places: ['singing-sand-dunes-dunhuang', 'world-devil-city-scenic-area'],
	},
	{
		site: terra,
		path: '/topics/landform-landscapes/#rivers',
		title: { zh: '长江怎样切出三峡？', en: 'How did the Yangtze carve the Three Gorges?' },
		themes: ['three-gorges'],
		places: ['baidicheng-and-qutang-gorge-scenic-area', 'osm-n3253807502', 'osm-w1557241412'],
	},
	{
		site: terra,
		path: '/topics/china-rivers/#china-lakes-module-river-connected',
		title: { zh: '长江水从哪里流进洞庭湖？', en: 'Where does water from the Yangtze enter Dongting Lake?' },
		themes: ['dongting'],
		places: ['yueyang-tower-scenic-area', 'overture-0b034384-828b-481e-b5ea-aa5aa8b41a55'],
	},
	{
		site: terra,
		path: '/topics/water-cycle/#module-case-qinghai-lake',
		title: { zh: '青海湖的水为什么是咸的？', en: 'Why is Qinghai Lake salty?' },
		themes: ['qinghai', 'plateau-lakes'],
		places: ['qinghai-lake'],
	},
	{
		site: terra,
		path: '/topics/china-provinces/#province-hong-kong',
		title: { zh: '维港两岸的高楼为什么紧贴海滨？', en: 'Why do high-rises hug the shores of Victoria Harbour?' },
		themes: ['hong-kong'],
		places: ['wd-q155643', 'wd-q17541'],
	},
]

export function relatedReading({ slug, themeId }: { slug?: string; themeId?: string }) {
	return readings.filter(({ places, themes }) =>
		slug !== undefined ? places.includes(slug) : themeId !== undefined && themes.includes(themeId),
	)
}
