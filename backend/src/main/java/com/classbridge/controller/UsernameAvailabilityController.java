package com.classbridge.controller;

import com.classbridge.dto.UsernameAvailabilityRequest;
import com.classbridge.dto.UsernameAvailabilityResponse;
import com.classbridge.repository.UserAccountRepository;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/username")
public class UsernameAvailabilityController {

    private final UserAccountRepository userAccountRepository;

    public UsernameAvailabilityController(UserAccountRepository userAccountRepository) {
        this.userAccountRepository = userAccountRepository;
    }

    @PostMapping("/availability")
    public ResponseEntity<UsernameAvailabilityResponse> checkAvailability(
            @Valid @RequestBody UsernameAvailabilityRequest request) {
        String username = request.getUsername().trim();
        return ResponseEntity.ok(new UsernameAvailabilityResponse(!userAccountRepository.existsByUsername(username)));
    }
}
