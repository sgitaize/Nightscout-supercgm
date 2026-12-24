#include "fields.h"

#define FIELDS_MAX_AGE_SEC 3600

static char s_fields[FIELDS_BUFFER] = "";
static time_t s_fields_at = 0;

// Cuts at a whole UTF-8 character
static void copy_text(char *buf, size_t len, const char *src, size_t n) {
  if (n >= len) {
    n = len - 1;
    while (n > 0 && ((uint8_t)src[n] & 0xC0) == 0x80) n--;
  }
  memcpy(buf, src, n);
  buf[n] = '\0';
}

bool fields_handle_inbox(DictionaryIterator *iter, uint32_t key) {
  Tuple *t = dict_find(iter, key);
  if (!t || t->type != TUPLE_CSTRING) return false;
  copy_text(s_fields, sizeof(s_fields), t->value->cstring, strlen(t->value->cstring));
  s_fields_at = time(NULL);
  return true;
}

void fields_text(int slot, char *buf, size_t len) {
  if (len == 0) return;
  buf[0] = '\0';
  if (s_fields_at > 0 && time(NULL) - s_fields_at <= FIELDS_MAX_AGE_SEC) {
    const char *p = s_fields;
    for (; slot > 0 && p; slot--) {
      p = strchr(p, '\n');
      if (p) p++;
    }
    if (p) {
      const char *end = strchr(p, '\n');
      copy_text(buf, len, p, end ? (size_t)(end - p) : strlen(p));
    }
  }
  if (!buf[0] && len > 2) memcpy(buf, "--", 3);
}
