// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

library ValidationLibrary {
    function isValidAadhaar(string memory a) internal pure returns (bool) {
        bytes memory b = bytes(a);
        if (b.length != 12) return false;
        for (uint256 i; i < 12; ++i) {
            if (b[i] < '0' || b[i] > '9') return false;
        }
        return true;
    }

    function isValidTaxId(string memory t, mapping(string => bool) storage used) internal view returns (bool) {
        return bytes(t).length > 0 && !used[t];
    }

    function isValidLicense(string memory l, mapping(string => bool) storage used) internal view returns (bool) {
        return bytes(l).length > 0 && !used[l];
    }

    function isValidOptionalTaxId(string memory t, mapping(string => bool) storage used) internal view returns (bool) {
        return bytes(t).length == 0 || !used[t];
    }

    function isValidAadhaarHash(string memory h, mapping(string => bool) storage used) internal view returns (bool) {
        return bytes(h).length > 0 && !used[h];
    }
}