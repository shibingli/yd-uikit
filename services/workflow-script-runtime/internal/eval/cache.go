package eval

import (
	"container/list"
	"crypto/sha256"
	"sync"

	"github.com/dop251/goja"
)

const programCacheSize = 256

type cacheKey [sha256.Size]byte

type cacheEntry struct {
	key     cacheKey
	program *goja.Program
}

// programCache is a bounded LRU of compiled Goja programs. Programs are safe
// to reuse across independent runtimes.
// programCache 是有界 LRU 编译程序缓存。编译程序可安全地跨独立运行时复用。
type programCache struct {
	mu      sync.Mutex
	max     int
	entries map[cacheKey]*list.Element
	lru     *list.List
}

func newProgramCache(max int) *programCache {
	if max <= 0 {
		max = programCacheSize
	}
	return &programCache{
		max:     max,
		entries: make(map[cacheKey]*list.Element, max),
		lru:     list.New(),
	}
}

func (c *programCache) get(key cacheKey) (*goja.Program, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	element, ok := c.entries[key]
	if !ok {
		return nil, false
	}
	c.lru.MoveToFront(element)
	entry, _ := element.Value.(*cacheEntry)
	return entry.program, true
}

func (c *programCache) put(key cacheKey, program *goja.Program) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if element, ok := c.entries[key]; ok {
		entry, _ := element.Value.(*cacheEntry)
		entry.program = program
		c.lru.MoveToFront(element)
		return
	}
	element := c.lru.PushFront(&cacheEntry{key: key, program: program})
	c.entries[key] = element
	for c.lru.Len() > c.max {
		oldest := c.lru.Back()
		if oldest == nil {
			break
		}
		entry, _ := oldest.Value.(*cacheEntry)
		delete(c.entries, entry.key)
		c.lru.Remove(oldest)
	}
}

func (c *programCache) len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.lru.Len()
}

func cacheKeyFor(mode, source string) cacheKey {
	hasher := sha256.New()
	_, _ = hasher.Write([]byte(mode))
	_, _ = hasher.Write([]byte{0})
	_, _ = hasher.Write([]byte(source))
	var key cacheKey
	copy(key[:], hasher.Sum(nil))
	return key
}
