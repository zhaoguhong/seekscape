import assert from 'node:assert/strict'

const path = '/?theme=west-lake-ten&lang=zh'
export default [
  {
    path,
    live: 'https://seekscape.zhaoguhong.com' + path,
    async check({ page, mobile, width, visible }) {
      const map = await visible('.atlas-map')
      assert(map.height > 180, 'Map collapsed')
      if (mobile) {
        assert(Math.abs(map.width - width) <= 1, 'Expected a full-width map on phones')
        await visible('.atlas-panel .sheet-grabber')
        assert(
          await page.evaluate(() =>
            [...document.querySelectorAll('.atlas-map .panel-edge')].every(
              (el) => !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden',
            ),
          ),
          'Desktop sidebar on phone',
        )
      } else {
        await visible('.atlas-panel')
      }
    },
  },
]
