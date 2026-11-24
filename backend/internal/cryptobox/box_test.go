package cryptobox

import (
	"bytes"
	"testing"
)

func TestSealRoundTrip(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	box, err := New(key)
	if err != nil {
		t.Fatal(err)
	}
	plain := []byte("regist-key-and-morning-not-a-real-secret")
	a, err := box.Seal(plain)
	if err != nil {
		t.Fatal(err)
	}
	b, err := box.Seal(plain)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(a, b) {
		t.Fatal("two seals of the same plaintext must differ")
	}
	got, err := box.Open(a)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, plain) {
		t.Fatalf("got %q", got)
	}
	a[len(a)-1] ^= 0xff
	if _, err := box.Open(a); err == nil {
		t.Fatal("tampered blob opened")
	}
}

func TestRejectsShortKey(t *testing.T) {
	if _, err := New([]byte("short")); err == nil {
		t.Fatal("expected error")
	}
}
