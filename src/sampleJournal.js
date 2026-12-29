import { defaults } from './utils/journal.js'
import { localDay } from './utils/entries.js'

const sample = defaults()
const articles = 'category-2'
const courses = 'category-3'

sample.categories.push(
  { id: 'web', parentId: articles, name: 'Web development', icon: '⌘', color: '#74839a' },
  { id: 'design', parentId: articles, name: 'Design', icon: '✎', color: '#9979a9' },
  { id: 'accessibility', parentId: 'web', name: 'Accessibility', icon: '◎', color: '#6d9378' },
  { id: 'javascript', parentId: courses, name: 'JavaScript', icon: '▣', color: '#687da4' },
)

sample.entries = [
  {
    id: 'a', category: articles, title: 'Keeping a reading journal', date: '2024-03-01',
    creator: 'Mira Shah', notes: 'Write down one question after each chapter.',
    duration: 12, rating: 4, tags: ['Reading', 'Notes'], favorite: true,
  },
  {
    id: 'b', category: 'web', title: 'Semantic HTML', date: '2024-03-02',
    creator: 'Open Web', duration: 18, status: 'In progress', tags: ['HTML'],
  },
  {
    id: 'c', category: 'accessibility', title: 'Keyboard navigation', date: '2024-03-03',
    rating: 5, duration: 25, tags: ['HTML', 'Usability'], favorite: true,
    takeaways: 'Check the tab order before adding shortcuts.',
    custom: { Level: 'Beginner' },
  },
  {
    id: 'd', category: 'accessibility', title: 'Form labels', date: '2024-03-04',
    status: 'Saved for later', tags: ['Forms'],
  },
  {
    id: 'e', category: 'design', title: 'Typography', date: '2024-03-05',
    rating: 4, tags: ['Design'], duration: 15,
  },
  {
    id: 'f', category: 'javascript', title: 'ES modules', date: '2024-03-06',
    status: 'In progress', tags: ['JavaScript'], duration: 80,
  },
  {
    id: 'g', category: 'category-5', title: 'A field guide to trees', date: '2024-03-07',
    duration: 190, tags: ['Nature'], rating: 5,
  },
]

// Enough recent material to try a second page at 25 entries per page.
const topics = [
  'Grid layouts', 'Flexbox', 'Media queries', 'Custom properties', 'Color contrast',
  'Focus indicators', 'Skip links', 'Form validation', 'Landmarks', 'Heading order',
  'Array methods', 'Maps and sets', 'Date formatting', 'Event propagation', 'Promises',
  'Controlled inputs', 'List keys', 'Component props', 'State updates', 'Effect cleanup',
]
const today = new Date()
topics.forEach((title, index) => {
  const tag = ['CSS', 'Accessibility', 'JavaScript', 'React'][Math.floor(index / 5)]
  sample.entries.push({
    id: 'study-' + index,
    category: index < 10 ? 'category-9' : 'category-3',
    title,
    date: localDay(today, -Math.floor(index / 2)),
    creator: 'Study group',
    duration: 10 + index * 2,
    rating: index % 6,
    status: ['Consumed', 'In progress', 'Saved for later'][index % 3],
    tags: [tag, 'Study'],
    favorite: index % 4 === 0,
  })
})

export default sample
