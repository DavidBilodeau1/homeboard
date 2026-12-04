/** MOCK_WRAPPED=1 serves this fixed recap, with every slide filled, to work on the slides without real data. */
export const demoRecap = (year) => ({
  year,
  generatedAt: new Date().toISOString(),
  calendar: {
    total: 258,
    months: [15, 23, 21, 19, 22, 17, 25, 14, 28, 35, 22, 17],
    weekdays: [10, 29, 46, 54, 50, 44, 25],
    busiestMonth: 9,
    busiestWeekday: 3,
    busiestDay: { day: `${year}-10-14`, count: 5 },
    top: [
      { title: 'Swimming', count: 17 },
      { title: 'Nails', count: 15 },
      { title: 'Nature daycare', count: 15 },
      { title: 'Dance class', count: 12 },
      { title: 'Soccer practice', count: 9 },
    ],
    trips: [
      { title: 'Summer holidays', days: 14, start: `${year}-08-01` },
      { title: 'Christmas break', days: 14, start: `${year}-12-21` },
      { title: 'Weekend at the lake', days: 3, start: `${year}-06-19` },
    ],
  },
  photos: {
    total: 713,
    days: 177,
    busiestMonth: 6,
    busiestDay: { day: `${year}-07-24`, count: 56, urls: ['/placeholders/photo1.svg', '/placeholders/photo2.svg', '/placeholders/photo1.svg', '/placeholders/photo2.svg'] },
    cities: { count: 11, top: ['Saguenay', 'Québec', 'Montréal'] },
  },
  outdoor: {
    from: `${year}-07-01`,
    temperature: { hottest: { value: 30.8, day: `${year}-07-08` }, coldest: { value: -11, day: `${year}-12-02` } },
    pool: { warmest: { value: 30.1, day: `${year}-08-08` } },
    air: { worst: { value: 159, day: `${year}-09-30` }, badDays: 47, threshold: 50 },
  },
  meals: {
    total: 57,
    distinct: 52,
    from: `${year}-07-13`,
    busiestMonth: 10,
    top: [{ name: 'Homemade pizza', count: 3 }, { name: 'Sausages', count: 3 }, { name: 'Tacos', count: 2 }],
  },
  errors: {},
})
