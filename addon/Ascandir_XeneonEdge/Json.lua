-- Ascandir - Xeneon Edge: kleiner JSON-Encoder (Lua 5.1)
local ADDON, ns = ...

local Json = {}
ns.Json = Json

local format, gsub, byte, tostring, type, pairs = string.format, string.gsub, string.byte, tostring, type, pairs
local concat, floor = table.concat, math.floor

local escapes = {
  ['"'] = '\\"', ['\\'] = '\\\\', ['\b'] = '\\b', ['\f'] = '\\f',
  ['\n'] = '\\n', ['\r'] = '\\r', ['\t'] = '\\t',
}

local function escapeString(s)
  -- WoW-Farbcodes und Hyperlinks entfernen, damit nur lesbarer Text ankommt
  s = gsub(s, "|c%x%x%x%x%x%x%x%x", "")
  s = gsub(s, "|r", "")
  s = gsub(s, "|H.-|h(.-)|h", "%1")
  s = gsub(s, '[%c"\\]', function(c)
    return escapes[c] or format("\\u%04x", byte(c))
  end)
  return '"' .. s .. '"'
end

local function isArray(t)
  local n = 0
  for k in pairs(t) do
    if type(k) ~= "number" or k < 1 or floor(k) ~= k then return false end
    n = n + 1
  end
  for i = 1, n do
    if t[i] == nil then return false end
  end
  return true, n
end

local encodeValue

local function encodeTable(t, out, depth)
  if depth > 20 then out[#out + 1] = "null" return end
  local arr, n = isArray(t)
  if arr and n > 0 then
    out[#out + 1] = "["
    for i = 1, n do
      if i > 1 then out[#out + 1] = "," end
      encodeValue(t[i], out, depth + 1)
    end
    out[#out + 1] = "]"
  elseif arr then
    out[#out + 1] = "[]"
  else
    out[#out + 1] = "{"
    local first = true
    for k, v in pairs(t) do
      local vt = type(v)
      if vt ~= "function" and vt ~= "userdata" and vt ~= "thread" then
        if not first then out[#out + 1] = "," end
        first = false
        out[#out + 1] = escapeString(tostring(k))
        out[#out + 1] = ":"
        encodeValue(v, out, depth + 1)
      end
    end
    out[#out + 1] = "}"
  end
end

encodeValue = function(v, out, depth)
  local vt = type(v)
  if vt == "nil" then
    out[#out + 1] = "null"
  elseif vt == "boolean" then
    out[#out + 1] = v and "true" or "false"
  elseif vt == "number" then
    if v ~= v or v == math.huge or v == -math.huge then
      out[#out + 1] = "null"
    elseif floor(v) == v and v > -1e15 and v < 1e15 then
      out[#out + 1] = format("%d", v)
    else
      out[#out + 1] = format("%.4f", v)
    end
  elseif vt == "string" then
    out[#out + 1] = escapeString(v)
  elseif vt == "table" then
    encodeTable(v, out, depth)
  else
    out[#out + 1] = "null"
  end
end

function Json.Encode(value)
  local out = {}
  encodeValue(value, out, 0)
  return concat(out)
end
