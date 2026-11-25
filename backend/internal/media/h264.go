package media

import "bytes"

// Annex-B start codes, as chiaki's bitstream parser expects
// (lib/src/bitstream.c, skip_startcode looks for 0x00000001).
var (
	start3 = []byte{0, 0, 1}
	start4 = []byte{0, 0, 0, 1}
)

// Prepare forwards an Annex-B access unit unchanged, prepending cached
// parameter sets when an IDR arrives without them. That is packetisation
// for the browser, not a transcode.
func Prepare(paramSets, annexB []byte) []byte {
	if len(annexB) == 0 {
		return nil
	}
	if !isIDR(annexB) || len(paramSets) == 0 || bytes.Contains(annexB, paramSets) {
		return append([]byte(nil), annexB...)
	}
	out := make([]byte, 0, len(paramSets)+len(annexB))
	out = append(out, paramSets...)
	out = append(out, annexB...)
	return out
}

// ParameterSets extracts SPS/PPS even when a sample also contains a picture.
func ParameterSets(annexB []byte) (sets []byte, only bool) {
	nals := split(annexB)
	if len(nals) == 0 {
		return nil, false
	}
	var buf []byte
	only = true
	for _, n := range nals {
		t := nalType(n)
		if t == 7 || t == 8 {
			buf = append(buf, start4...)
			buf = append(buf, n...)
			continue
		}
		only = false
	}
	return buf, only && len(buf) > 0
}

// A console can send SPS and PPS in separate callbacks. Retain the other
// type so the next keyframe is decodable by peers joining mid-turn.
func cacheParameterSets(previous, update []byte) []byte {
	var out []byte
	old, fresh := split(previous), split(update)
	for _, kind := range []byte{7, 8} {
		source := old
		for _, nal := range fresh {
			if nalType(nal) == kind {
				source = fresh
				break
			}
		}
		for _, nal := range source {
			if nalType(nal) == kind {
				out = append(out, start4...)
				out = append(out, nal...)
			}
		}
	}
	return out
}

func isIDR(annexB []byte) bool {
	for _, n := range split(annexB) {
		if nalType(n) == 5 {
			return true
		}
	}
	return false
}

func nalType(nal []byte) byte {
	if len(nal) == 0 {
		return 0
	}
	return nal[0] & 0x1f
}

func split(b []byte) [][]byte {
	var out [][]byte
	for len(b) > 0 {
		i := findStart(b)
		if i < 0 {
			if len(out) == 0 && len(b) > 0 {
				out = append(out, b)
			}
			break
		}
		sc := 3
		if i+3 < len(b) && b[i] == 0 && b[i+1] == 0 && b[i+2] == 0 && b[i+3] == 1 {
			sc = 4
		}
		rest := b[i+sc:]
		next := findStart(rest)
		if next < 0 {
			out = append(out, rest)
			break
		}
		out = append(out, rest[:next])
		b = rest[next:]
	}
	return out
}

func findStart(b []byte) int {
	for i := 0; i+3 < len(b); i++ {
		if bytes.Equal(b[i:i+4], start4) || (i+3 < len(b) && bytes.Equal(b[i:i+3], start3) && (i+3 == len(b) || b[i+3] != 0)) {
			return i
		}
	}
	return -1
}
