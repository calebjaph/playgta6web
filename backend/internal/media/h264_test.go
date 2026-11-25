package media

import (
	"bytes"
	"testing"
)

func TestPreparePrependsParameterSetsToIDR(t *testing.T) {
	sps := []byte{0, 0, 0, 1, 0x67, 0x42, 0x00, 0x0a}
	pps := []byte{0, 0, 0, 1, 0x68, 0xce}
	params := append(append([]byte{}, sps...), pps...)
	idr := []byte{0, 0, 0, 1, 0x65, 0x88, 0x84}
	got := Prepare(params, idr)
	if !bytes.HasPrefix(got, params) || !bytes.HasSuffix(got, idr) {
		t.Fatalf("got %x", got)
	}
	// A P-frame is forwarded unchanged.
	p := []byte{0, 0, 0, 1, 0x41, 0x9a}
	if !bytes.Equal(Prepare(params, p), p) {
		t.Fatal("p-frame was rewritten")
	}
	sets, only := ParameterSets(params)
	if !only || !bytes.Equal(sets, params) {
		t.Fatalf("sets %x only %v", sets, only)
	}
}

func TestLateJoinHeadersFromMixedAndSeparateSamples(t *testing.T) {
	sps := []byte{0, 0, 0, 1, 0x67, 0x42}
	pps := []byte{0, 0, 0, 1, 0x68, 0xce}
	idr := []byte{0, 0, 0, 1, 0x65, 0x88}
	first := append([]byte{0, 0, 1, 0x09, 0x10}, sps...)
	headers, only := ParameterSets(append(first, idr...))
	if only || !bytes.Equal(headers, sps) {
		t.Fatalf("mixed picture headers %x", headers)
	}
	params := cacheParameterSets(headers, pps)
	want := append(append(append([]byte{}, sps...), pps...), idr...)
	if got := Prepare(params, idr); !bytes.Equal(got, want) {
		t.Fatalf("late join IDR %x", got)
	}
}
