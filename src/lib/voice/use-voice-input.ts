"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { sttEngine } from "./stt";

interface UseVoiceInputOptions {
  onTranscript: (newText: string) => void;
  currentInput: string;
}

export function useVoiceInput({ onTranscript, currentInput }: UseVoiceInputOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const smoothedAudioLevelRef = useRef(0);
  const lastAudioUpdateRef = useRef(0);
  const startingRecordingRef = useRef(false);
  const isMountedRef = useRef(true);
  const audioChunksRef = useRef<Blob[]>([]);
  const baseInputRef = useRef<string>("");

  const startAudioAnalysis = useCallback(async (stream: MediaStream) => {
    if (typeof window === "undefined" || !window.AudioContext) return;

    try {
      const audioContext = new AudioContext();
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      audioContext.createMediaStreamSource(stream).connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      const samples = new Uint8Array(analyser.fftSize);
      const updateLevel = () => {
        const activeAnalyser = analyserRef.current;
        if (!activeAnalyser) return;

        activeAnalyser.getByteTimeDomainData(samples);
        let sumSquares = 0;
        for (let index = 0; index < samples.length; index += 1) {
          const sample = (samples[index] - 128) / 128;
          sumSquares += sample * sample;
        }

        const rms = Math.sqrt(sumSquares / samples.length);
        const targetLevel = Math.min(1, Math.max(0, (rms - 0.012) * 6));
        smoothedAudioLevelRef.current +=
          (targetLevel - smoothedAudioLevelRef.current) *
          (targetLevel > smoothedAudioLevelRef.current ? 0.42 : 0.16);

        const now = performance.now();
        if (now - lastAudioUpdateRef.current >= 50) {
          setAudioLevel(smoothedAudioLevelRef.current);
          lastAudioUpdateRef.current = now;
        }

        animationFrameRef.current = requestAnimationFrame(updateLevel);
      };

      animationFrameRef.current = requestAnimationFrame(updateLevel);
    } catch (error) {
      console.warn("Could not start microphone level analysis:", error);
    }
  }, []);

  const stopAudioResources = useCallback(() => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    analyserRef.current = null;
    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close().catch(() => undefined);
    }

    audioStreamRef.current?.getTracks().forEach((track) => track.stop());
    audioStreamRef.current = null;
    smoothedAudioLevelRef.current = 0;
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (sttEngine.getIsListening()) sttEngine.stop();
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
      }
      analyserRef.current = null;

      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        try {
          recorder.stop();
        } catch {
          // The recorder may have stopped while the component was unmounting.
        }
      }

      audioStreamRef.current?.getTracks().forEach((track) => track.stop());
      const audioContext = audioContextRef.current;
      if (audioContext && audioContext.state !== "closed") {
        void audioContext.close().catch(() => undefined);
      }
    };
  }, []);

  // Keep reference to latest input
  const currentInputRef = useRef(currentInput);
  useEffect(() => {
    currentInputRef.current = currentInput;
  }, [currentInput]);

  /**
   * Fallback: Records audio via MediaRecorder and transcribes with Gemini API
   */
  const startMediaRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isMountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      audioStreamRef.current = stream;
      void startAudioAnalysis(stream);
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/ogg";

      const recorder = new MediaRecorder(stream, { mimeType });

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stopAudioResources();

        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        if (audioBlob.size < 100) {
          setIsRecording(false);
          return;
        }

        setIsTranscribing(true);

        try {
          const formData = new FormData();
          formData.append("audio", audioBlob, "recording.webm");

          const res = await fetch("/api/voice/transcribe", {
            method: "POST",
            body: formData,
          });

          const data = await res.json();
          if (data.text) {
            const base = baseInputRef.current;
            const separator = base && !base.endsWith(" ") ? " " : "";
            onTranscript(`${base}${separator}${data.text}`);
          }
        } catch (err: unknown) {
          console.error("Transcription fallback failed:", err);
          setErrorMessage("Failed to transcribe audio. Please try again.");
        } finally {
          setIsTranscribing(false);
          setIsRecording(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setErrorMessage(null);
    } catch (err: unknown) {
      console.error("Microphone access denied or failed:", err);
      stopAudioResources();
      setIsRecording(false);
      setErrorMessage("Microphone access denied. Please allow microphone permissions.");
    }
  }, [onTranscript, startAudioAnalysis, stopAudioResources]);

  const stopMediaRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  }, []);

  /**
   * Toggle voice recording
   */
  const toggleRecording = useCallback(async () => {
    setErrorMessage(null);

    // If currently recording, stop
    if (isRecording) {
      if (sttEngine.getIsSupported() && sttEngine.getIsListening()) {
        sttEngine.stop();
        setIsRecording(false);
      } else {
        stopMediaRecording();
      }
      // Always release the physical mic, even if the engine's own
      // onListeningChange callback never arrived.
      stopAudioResources();
      return;
    }

    if (startingRecordingRef.current) return;
    startingRecordingRef.current = true;

    // Starting new recording: snapshot current input
    baseInputRef.current = currentInputRef.current;

    // 1. Primary: Browser Web Speech Recognition
    if (sttEngine.getIsSupported()) {
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          if (!isMountedRef.current) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          audioStreamRef.current = stream;
          void startAudioAnalysis(stream);
        }

        setIsRecording(true);
        sttEngine.start({
          onTranscript: (transcript, isFinal) => {
            const base = baseInputRef.current;
            const separator = base && !base.endsWith(" ") ? " " : "";
            onTranscript(`${base}${separator}${transcript}`);
            if (isFinal) {
              baseInputRef.current = `${base}${separator}${transcript}`;
            }
          },
          onListeningChange: (listening) => {
            setIsRecording(listening);
            if (!listening) stopAudioResources();
          },
          onError: (err) => {
            console.warn("Web Speech API error, falling back to MediaRecorder:", err);
            sttEngine.stop();
            setIsRecording(false);
            // Fallback to MediaRecorder + Gemini
            void startMediaRecording();
          }
        });
      } catch (err: unknown) {
        console.error("Microphone access denied or failed:", err);
        stopAudioResources();
        setIsRecording(false);
        setErrorMessage("Microphone access denied. Please allow microphone permissions.");
      } finally {
        startingRecordingRef.current = false;
      }
    } else if (typeof navigator !== "undefined" && navigator.mediaDevices) {
      // 2. Fallback: MediaRecorder + Gemini Audio API
      try {
        await startMediaRecording();
      } finally {
        startingRecordingRef.current = false;
      }
    } else {
      setErrorMessage("Voice input is not supported in this browser.");
      startingRecordingRef.current = false;
    }
  }, [
    isRecording,
    onTranscript,
    startAudioAnalysis,
    startMediaRecording,
    stopAudioResources,
    stopMediaRecording,
  ]);

  const stopRecording = useCallback(() => {
    const isSpeechRecognitionActive = sttEngine.getIsSupported() && sttEngine.getIsListening();
    const isMediaRecording = Boolean(
      mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive"
    );

    if (isSpeechRecognitionActive) {
      sttEngine.stop();
    }
    stopMediaRecording();
    stopAudioResources();
    setIsRecording(false);
  }, [stopAudioResources, stopMediaRecording]);

  return {
    isRecording,
    isTranscribing,
    audioLevel,
    errorMessage,
    toggleRecording,
    stopRecording,
  };
}
