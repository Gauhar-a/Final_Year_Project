
// Select all role buttons
const roleButtons = document.querySelectorAll(".role-btn");

// Store the currently selected role
let selectedRole = "Admin";

// Add click functionality to each button
roleButtons.forEach(button => {

    button.addEventListener("click", () => {

        // Remove active class from all buttons
        roleButtons.forEach(btn => {
            btn.classList.remove("active");
        });

        // Add active class to the clicked button
        button.classList.add("active");

        // Store the selected role
        selectedRole = button.textContent.trim();

    });

});

// Select login input fields
const userIdInput = document.querySelector("#user-id");
const passwordInput = document.querySelector("#password");
const loginMessage = document.querySelector("#login-message");
// Select the login form
// Select the Show/Hide Password button
const togglePassword = document.querySelector("#toggle-password");
// Show or hide the password
togglePassword.addEventListener("click", () => {

    if (passwordInput.type === "password") {

        passwordInput.type = "text";
        togglePassword.textContent = "Hide";

    } else {

        passwordInput.type = "password";
        togglePassword.textContent = "Show";

    }

});
const loginForm = document.querySelector("#login-form");

// Listen for login form submission
loginForm.addEventListener("submit", (event) => {

    event.preventDefault();
    // Clear previous message and styling
    loginMessage.textContent = "";
    loginMessage.classList.remove("message-error", "message-success");
    // Get values entered by the user
    const userId = userIdInput.value;
    // Check whether the User ID is empty
    if (userId.trim() === "") {

        loginMessage.textContent = "Please enter your Email or Staff ID.";
        loginMessage.classList.add("message-error");
        return;
    }
    const password = passwordInput.value;
    if (password === "") {

        loginMessage.textContent = "Please enter your password.";
        loginMessage.classList.add("message-error");
        return;
    }


    fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: userId.trim(), password, role: selectedRole })
    }).then(async response => {
        const data = await response.json();
        if (response.ok) {
            location.href = data.role === "Admin" ? "admin.html" : "faculty-home.html";
        } else {
            loginMessage.textContent = data.error;
            loginMessage.classList.add("message-error");
        }
    }).catch(() => {
        loginMessage.textContent = "Cannot reach the server.";
        loginMessage.classList.add("message-error");
    });
});
