// V2: load only the selected lesson; no changes to legacy progress.
export function createVocabularyLoader({base = '/vocabulary/', fetcher = globalThis.fetch, maxCachedLessons = 12} = {}) {
  const cache = new Map();
  let catalogPromise;
  async function read(path) {
    const response = await fetcher(base + path);
    if (!response.ok) throw new Error(`Không tải được dữ liệu (${response.status})`);
    return response.json();
  }
  function catalog() {
    if (!catalogPromise) catalogPromise = read('catalog.json').then(data => {
      if (data.version !== 2 || !Array.isArray(data.collections)) throw new Error('Danh mục không hợp lệ');
      return data;
    }).catch(error => { catalogPromise = undefined; throw error; });
    return catalogPromise;
  }
  async function lesson(collectionId, topicId, lessonId) {
    const data = await catalog();
    const entry = data.collections.find(c => c.id === collectionId)?.topics.find(t => t.id === topicId)?.lessons.find(l => l.id === lessonId);
    if (!entry || !/^[a-z0-9-]+\/[a-z0-9-]+\/\d{3}\.json$/.test(entry.path)) throw new Error('Không tìm thấy bài học');
    if (cache.has(entry.path)) {
      const value = cache.get(entry.path); cache.delete(entry.path); cache.set(entry.path, value); return value;
    }
    const pending = read(entry.path).then(value => {
      if (value.id !== entry.id || !Array.isArray(value.items) || value.items.length !== entry.count || new Set(value.items.map(i => i.id)).size !== entry.count) throw new Error('Dữ liệu bài học không hợp lệ');
      return value;
    }).catch(error => { if (cache.get(entry.path) === pending) cache.delete(entry.path); throw error; });
    cache.set(entry.path, pending);
    while (cache.size > Math.max(1,maxCachedLessons)) cache.delete(cache.keys().next().value);
    return pending;
  }
  return {catalog, lesson, clearCache: () => cache.clear()};
}
