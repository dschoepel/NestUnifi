package onvif

import (
	"strings"
	"testing"
)

func TestSoundIsReportedOnlyForAStreamThatHasIt(t *testing.T) {
	ask := func(s *Server, action, inner string) string {
		t.Helper()
		body := "<" + action + ` xmlns="http://www.onvif.org/ver10/media/wsdl">` + inner + "</" + action + ">"
		r := post(t, s, "/onvif/media_service", soapEnv(wsseHeader("admin", "secret"), body))
		assertValidXML(t, r.Body.Bytes())
		return r.Body.String()
	}
	s := testServer(t)
	silent := ask(s, "GetProfiles", "")
	if strings.Contains(silent, "Audio") {
		t.Fatal("a stream without sound reports sound")
	}
	for _, action := range []string{"GetAudioSources", "GetAudioSourceConfigurations", "GetAudioEncoderConfigurations"} {
		if got := ask(s, action, ""); !strings.Contains(got, "<trt:"+action+"Response></trt:"+action+"Response>") {
			t.Errorf("%s without sound = %s", action, got)
		}
	}
	if got := ask(s, "GetAudioEncoderConfigurationOptions", ""); !strings.Contains(got, "ActionNotSupported") {
		t.Errorf("options without sound = %s", got)
	}

	s.dev.Streams[0].Audio = true
	profiles := ask(s, "GetProfiles", "")
	if n := strings.Count(profiles, "<tt:AudioEncoderConfiguration "); n != 1 {
		t.Fatalf("%d profiles report sound, want 1", n)
	}
	last := -1
	for _, node := range []string{"VideoSource", "AudioSource", "VideoEncoder", "AudioEncoder"} {
		at := strings.Index(profiles, "<tt:"+node+"Configuration ")
		if at <= last {
			t.Fatalf("%s is missing or out of order", node)
		}
		last = at
	}
	for action, want := range map[string]string{
		"GetAudioSources":                         `<trt:AudioSources token="mic">`,
		"GetAudioSourceConfigurations":            `<trt:Configurations token="asc">`,
		"GetCompatibleAudioSourceConfigurations":  `<trt:Configurations token="asc">`,
		"GetAudioSourceConfiguration":             `<trt:Configuration token="asc">`,
		"GetAudioEncoderConfigurations":           "<tt:Encoding>G711</tt:Encoding>",
		"GetCompatibleAudioEncoderConfigurations": "<tt:SampleRate>8</tt:SampleRate>",
		"GetAudioEncoderConfiguration":            `<trt:Configuration token="aec">`,
		"GetAudioEncoderConfigurationOptions":     "<tt:Items>8</tt:Items>",
	} {
		if got := ask(s, action, ""); !strings.Contains(got, "<trt:"+action+"Response>") || !strings.Contains(got, want) {
			t.Errorf("%s = %s", action, got)
		}
	}
}
