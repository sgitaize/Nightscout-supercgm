#pragma once
#include <pebble.h>

// pebble-cgm fields – text of plugin values for the complications (js/fields.js).
// The phone sends one string with a line per slot and repeats it every 15 min; without
// a message for an hour the values count as gone.

#define FIELDS_BUFFER 192

// Takes the message with `key`; true = the texts changed or were confirmed, redraw.
bool fields_handle_inbox(DictionaryIterator *iter, uint32_t key);

// Text of a slot (0 = first line), "--" while there is none.
void fields_text(int slot, char *buf, size_t len);
